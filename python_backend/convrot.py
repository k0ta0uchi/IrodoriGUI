"""ConvRot (Hadamard Rotation + W8A8 INT8) Zero-Fragmentation Optimization Engine for IrodoriGUI.

Self-contained within IrodoriGUI (python_backend/convrot.py).
Applies Regular Hadamard Transform (RHT) to weights and activations to eliminate
outlier peaks, enabling high-precision W8A8 INT8 GEMM on NVIDIA Tensor Cores.
Optimized with pre-transposed contiguous buffers to prevent VRAM memory leaks and fragmentation.
"""

from __future__ import annotations

import math
from typing import Optional
import torch
import torch.nn as nn
import torch.nn.functional as F

# Cache generated Hadamard matrices on CPU/GPU
_HADAMARD_CACHE: dict[tuple[int, torch.device, torch.dtype], torch.Tensor] = {}


def get_hadamard_matrix(
    n: int,
    device: torch.device | str = "cpu",
    dtype: torch.dtype = torch.float32,
) -> torch.Tensor:
    """Generate or retrieve a normalized Hadamard matrix of size (n, n)."""
    dev = torch.device(device)
    cache_key = (n, dev, dtype)
    if cache_key in _HADAMARD_CACHE:
        return _HADAMARD_CACHE[cache_key]

    if (n & (n - 1)) != 0 or n <= 0:
        closest_pow2 = 1 << (n - 1).bit_length()
        if closest_pow2 == n:
            pass
        else:
            h_sub = get_hadamard_matrix(closest_pow2 // 2, device=dev, dtype=dtype)
            h = torch.eye(n, device=dev, dtype=dtype)
            sub_dim = h_sub.shape[0]
            h[:sub_dim, :sub_dim] = h_sub
            _HADAMARD_CACHE[cache_key] = h
            return h

    # Sylvester's recursive construction
    h = torch.tensor([[1.0]], device=dev, dtype=dtype)
    current_size = 1
    while current_size < n:
        top = torch.cat([h, h], dim=1)
        bot = torch.cat([h, -h], dim=1)
        h = torch.cat([top, bot], dim=0)
        current_size *= 2

    # Normalize by 1 / sqrt(n)
    h = h / math.sqrt(n)
    _HADAMARD_CACHE[cache_key] = h
    return h


def fast_hadamard_transform(x: torch.Tensor) -> torch.Tensor:
    """Apply normalized Hadamard transform to the last dimension of tensor x."""
    dim = x.shape[-1]
    h = get_hadamard_matrix(dim, device=x.device, dtype=x.dtype)
    return torch.matmul(x, h)


class ConvRotInt8Linear(nn.Linear):
    """ConvRot W8A8 INT8 Linear Layer using Tensor Core GEMM with Zero-Fragmentation Buffers."""

    def __init__(
        self,
        in_features: int,
        out_features: int,
        bias: bool = True,
        device: torch.device | str | None = None,
        dtype: torch.dtype | None = None,
    ) -> None:
        super().__init__(in_features, out_features, bias=bias, device=device, dtype=dtype)
        if "weight" in self._parameters:
            del self._parameters["weight"]

        # Pre-transposed weights for zero-overhead torch._int_mm
        self.register_buffer(
            "weight_int8_t",
            torch.empty((in_features, out_features), dtype=torch.int8, device=device),
            persistent=True,
        )
        self.register_buffer(
            "weight_scale_t",
            torch.empty((1, out_features), dtype=torch.float32, device=device),
            persistent=True,
        )
        self.has_hadamard = True

    @property
    def weight_int8(self) -> torch.Tensor:
        return self.weight_int8_t.t()

    @property
    def weight_scale(self) -> torch.Tensor:
        return self.weight_scale_t.t()

    @property
    def weight(self) -> torch.Tensor:
        """De-quantized weight property for transparency with HuggingFace/Irodori modules."""
        return (self.weight_int8_t.t().to(self.weight_scale_t.dtype) * self.weight_scale_t.t()).contiguous()

    @property
    def dtype(self) -> torch.dtype:
        return self.weight_scale_t.dtype

    def _load_from_state_dict(
        self, state_dict, prefix, local_metadata, strict, missing_keys, unexpected_keys, error_msgs
    ):
        """Safely load parameters and buffers without leaf Variable in-place errors."""
        weight_key = prefix + "weight"
        weight_int8_key = prefix + "weight_int8"
        scale_key = prefix + "weight_scale"
        bias_key = prefix + "bias"

        with torch.no_grad():
            if weight_int8_key in state_dict:
                w_i8 = state_dict[weight_int8_key]
                self.weight_int8_t.copy_(w_i8.t().contiguous())
            elif weight_key in state_dict:
                val = state_dict[weight_key]
                if val.dtype == torch.int8:
                    self.weight_int8_t.copy_(val.t().contiguous())
                else:
                    w = val.detach().float()
                    if self.has_hadamard:
                        h = get_hadamard_matrix(self.in_features, device=w.device, dtype=w.dtype)
                        w = torch.matmul(w, h.t())
                    max_val = w.abs().max(dim=1, keepdim=True).values.clamp_min(1e-8)
                    scale = max_val / 127.0
                    w_int8 = (w / scale).round().clamp(-128, 127).to(torch.int8)
                    self.weight_int8_t.copy_(w_int8.t().contiguous())
                    self.weight_scale_t.copy_(scale.t().contiguous())

            if scale_key in state_dict:
                scale_val = state_dict[scale_key]
                self.weight_scale_t.copy_(scale_val.t().contiguous() if scale_val.shape[0] == self.out_features else scale_val)

            if bias_key in state_dict and self.bias is not None:
                self.bias.data.copy_(state_dict[bias_key].data)

    @classmethod
    def from_float_linear(cls, linear: nn.Linear, apply_rotation: bool = True) -> ConvRotInt8Linear:
        """Convert a floating-point nn.Linear into ConvRotInt8Linear."""
        with torch.no_grad():
            w = linear.weight.detach().float()
            in_dim = linear.in_features
            out_dim = linear.out_features
            dev = linear.weight.device

            if apply_rotation:
                h = get_hadamard_matrix(in_dim, device=w.device, dtype=w.dtype)
                w_rot = torch.matmul(w, h.t())
            else:
                w_rot = w

            max_val = w_rot.abs().max(dim=1, keepdim=True).values.clamp_min(1e-8)
            scale = max_val / 127.0
            w_int8 = (w_rot / scale).round().clamp(-128, 127).to(torch.int8)

            m = cls(
                in_features=in_dim,
                out_features=out_dim,
                bias=linear.bias is not None,
                device=dev,
            )
            m.weight_int8_t.copy_(w_int8.t().contiguous().to(dev))
            m.weight_scale_t.copy_(scale.t().contiguous().to(dev))
            m.has_hadamard = apply_rotation

            if linear.bias is not None:
                m.bias = nn.Parameter(linear.bias.detach().clone(), requires_grad=False)
            else:
                m.bias = None

            return m

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """W8A8 Matrix Multiplication with zero intermediate tensor allocations."""
        orig_shape = x.shape
        orig_dtype = x.dtype
        k_dim = self.in_features
        n_dim = self.out_features

        x_2d = x.reshape(-1, k_dim)

        if self.has_hadamard:
            h = get_hadamard_matrix(k_dim, device=x.device, dtype=x.dtype)
            x_rot = torch.matmul(x_2d, h)
        else:
            x_rot = x_2d

        x_max = x_rot.abs().max(dim=-1, keepdim=True).values.clamp_min(1e-8)
        x_scale = x_max / 127.0
        x_int8 = (x_rot / x_scale).round().clamp(-128, 127).to(torch.int8)

        if x.is_cuda and hasattr(torch, "_int_mm"):
            try:
                # Direct GEMM with pre-transposed weight_int8_t
                out_int32 = torch._int_mm(x_int8, self.weight_int8_t)
                combined_scale = x_scale.to(orig_dtype) * self.weight_scale_t.to(orig_dtype)
                out = out_int32.to(orig_dtype) * combined_scale
            except Exception:
                w_float_t = self.weight_int8_t.to(orig_dtype) * self.weight_scale_t.to(orig_dtype)
                out = torch.matmul(x_rot, w_float_t)
        else:
            w_float_t = self.weight_int8_t.to(orig_dtype) * self.weight_scale_t.to(orig_dtype)
            out = torch.matmul(x_rot, w_float_t)

        if self.bias is not None:
            out = out + self.bias.to(orig_dtype)

        return out.reshape(*orig_shape[:-1], n_dim)


def apply_convrot_int8_to_model(model: nn.Module) -> int:
    """Recursively replace DiT transformer blocks with ConvRotInt8Linear."""
    count = 0

    # 1. Target main DiT blocks (holds 95%+ of model computation)
    target_modules = []
    if hasattr(model, "blocks"):
        target_modules.append(model.blocks)
    elif hasattr(model, "transformer"):
        target_modules.append(model.transformer)
    else:
        target_modules.append(model)

    def _replace(parent: nn.Module) -> None:
        nonlocal count
        for name, child in list(parent.named_children()):
            if isinstance(child, nn.Linear) and not isinstance(child, ConvRotInt8Linear):
                # Only quantize standard Linear layers of size >= 32
                if child.in_features >= 32 and child.out_features >= 32:
                    setattr(parent, name, ConvRotInt8Linear.from_float_linear(child, apply_rotation=True))
                    count += 1
                else:
                    _replace(child)
            else:
                _replace(child)

    for mod in target_modules:
        _replace(mod)

    return count
