#!/usr/bin/env python3
"""Irodori-TTS ConvRot (Hadamard Rotation + INT8) Model Converter.

Converts full-precision / BF16 Irodori-TTS checkpoints (.safetensors) into
high-performance ConvRot INT8 checkpoints compatible with ComfyUI and IrodoriGUI.
Supports local safetensors paths and Hugging Face repository IDs.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
import torch

try:
    from safetensors.torch import load_file, save_file
except ImportError:
    print("Error: safetensors is required. Install with: pip install safetensors", file=sys.stderr)
    sys.exit(1)

# Import Hadamard utility from python_backend
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python_backend"))
from convrot import get_hadamard_matrix

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def resolve_input_model(input_arg: str) -> tuple[Path, str]:
    """Resolve local path or Hugging Face repo to a local .safetensors file path and stem name."""
    p = Path(input_arg)
    if p.is_file():
        stem = p.stem
        return p.resolve(), stem

    # Check if this is a Hugging Face repo (e.g. 'Aratako/Irodori-TTS-v4.1-Small')
    if "/" in input_arg:
        print(f"[ConvRot Converter] Detected Hugging Face repo ID: {input_arg}")
        try:
            from huggingface_hub import hf_hub_download
            repo_id = input_arg.strip()
            # Most Irodori models have 'model.safetensors'
            print(f"[ConvRot Converter] Downloading model.safetensors from Hugging Face ({repo_id})...")
            downloaded = hf_hub_download(repo_id=repo_id, filename="model.safetensors")
            repo_name = repo_id.split("/")[-1]
            return Path(downloaded).resolve(), repo_name
        except Exception as e:
            raise RuntimeError(f"Failed to download model from Hugging Face ({input_arg}): {e}")

    # Check common locations
    candidates = [
        Path(r"C:\Workspace\IrodoriGUI\models") / input_arg,
        Path(r"C:\Workspace\IrodoriGUI\models") / f"{input_arg}.safetensors",
        Path(r"J:\Irodori-TTS") / input_arg,
        Path(r"J:\Irodori-TTS") / f"{input_arg}.safetensors",
        Path(r"J:\Irodori-TTS\checkpoints") / input_arg,
        Path(r"J:\Irodori-TTS\checkpoints") / f"{input_arg}.safetensors",
    ]
    for c in candidates:
        if c.is_file():
            return c.resolve(), c.stem

    raise FileNotFoundError(f"Could not find checkpoint or Hugging Face repo: {input_arg}")


def convert_checkpoint_to_convrot(
    input_path_or_repo: str | Path,
    output_path: str | Path | None = None,
    device: str = "cuda" if torch.cuda.is_available() else "cpu",
    target_layer_filter: str = "transformer",
) -> Path:
    input_file, model_stem = resolve_input_model(str(input_path_or_repo))

    if output_path is None:
        models_dir = Path(__file__).resolve().parent.parent / "models"
        models_dir.mkdir(parents=True, exist_ok=True)
        if "convrot" not in model_stem.lower():
            output_path = models_dir / f"{model_stem}-int8-convrot.safetensors"
        else:
            output_path = models_dir / f"{model_stem}_converted.safetensors"
    else:
        output_path = Path(output_path).resolve()

    output_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"\n==================================================")
    print(f"[ConvRot Converter] Irodori-TTS ConvRot INT8 Model Converter")
    print(f"==================================================")
    print(f"Source Model     : {input_path_or_repo}")
    print(f"Input Checkpoint : {input_file}")
    print(f"Output Path      : {output_path}")
    print(f"Processing Device: {device}")
    print(f"--------------------------------------------------")

    t0 = time.perf_counter()

    # Load original safetensors and metadata
    state_dict = load_file(str(input_file), device="cpu")
    
    # Try reading original metadata
    metadata = {}
    try:
        from safetensors import safe_open
        with safe_open(str(input_file), framework="pt") as f:
            metadata = f.metadata() or {}
    except Exception:
        pass

    new_state_dict: dict[str, torch.Tensor] = {}
    converted_count = 0
    skipped_count = 0

    print(f"Scanning and transforming {len(state_dict)} tensors...")

    with torch.no_grad():
        for key, tensor in state_dict.items():
            # Check if this tensor is a Linear weight in the transformer/DiT blocks
            is_linear_weight = (
                tensor.ndim == 2
                and key.endswith(".weight")
                and (target_layer_filter.lower() in key.lower() or "blocks." in key.lower() or "proj" in key.lower() or "linear" in key.lower())
                and tensor.shape[0] >= 32
                and tensor.shape[1] >= 32
            )

            if is_linear_weight:
                out_dim, in_dim = tensor.shape
                w = tensor.to(device=device, dtype=torch.float32)

                # 1. Apply Hadamard rotation to weights: W_rot = W @ H^T
                h = get_hadamard_matrix(in_dim, device=device, dtype=torch.float32)
                w_rot = torch.matmul(w, h.t())

                # 2. Symmetric INT8 Quantization (Row-wise / Channel-wise)
                max_val = w_rot.abs().max(dim=1, keepdim=True).values.clamp_min(1e-8)
                scale = max_val / 127.0
                w_int8 = (w_rot / scale).round().clamp(-128, 127).to(torch.int8)

                # Save rotated INT8 weight and corresponding scale
                new_state_dict[key] = w_int8.cpu()
                scale_key = key.replace(".weight", ".weight_scale")
                new_state_dict[scale_key] = scale.cpu()
                converted_count += 1
            else:
                # Keep other weights (biases, embeddings, norms, scales) in original precision
                new_state_dict[key] = tensor
                skipped_count += 1

    # Update metadata
    updated_metadata = dict(metadata)
    updated_metadata["quantization"] = "int8_convrot"
    updated_metadata["converter"] = "IrodoriGUI-ConvRot-v1"
    updated_metadata["converted_layers"] = str(converted_count)
    updated_metadata["source_model"] = str(input_path_or_repo)

    print(f"Saving ConvRot safetensors to disk...")
    save_file(new_state_dict, str(output_path), metadata=updated_metadata)

    elapsed = time.perf_counter() - t0
    orig_size_mb = input_file.stat().st_size / (1024 * 1024)
    new_size_mb = output_path.stat().st_size / (1024 * 1024)
    reduction = (1.0 - (new_size_mb / orig_size_mb)) * 100.0

    print(f"==================================================")
    print(f"✅ Conversion Complete in {elapsed:.2f} seconds!")
    print(f"Quantized Linear Layers : {converted_count}")
    print(f"Preserved Native Layers : {skipped_count}")
    print(f"Original Size           : {orig_size_mb:.2f} MB")
    print(f"ConvRot INT8 Size       : {new_size_mb:.2f} MB ({reduction:.1f}% reduction)")
    print(f"Output File             : {output_path}")
    print(f"==================================================\n")

    return output_path


def main():
    parser = argparse.ArgumentParser(description="Convert Irodori-TTS models to ConvRot INT8 format")
    parser.add_argument("input", nargs="?", default=None, help="Path to input .safetensors or Hugging Face repo ID")
    parser.add_argument("-o", "--output", help="Path to output .safetensors")
    parser.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu", help="Device for conversion (cuda/cpu)")
    parser.add_argument("--all-v4-1", action="store_true", help="Convert both Irodori-TTS-v4.1-Small and Irodori-TTS-v4.1-Anime")

    args = parser.parse_args()

    if args.all_v4_1:
        targets = [
            ("Aratako/Irodori-TTS-v4.1-Small", None),
            ("phasefield-audio/Irodori-TTS-v4.1-Anime", None),
        ]
        for t_in, t_out in targets:
            convert_checkpoint_to_convrot(t_in, t_out, device=args.device)
    elif args.input:
        convert_checkpoint_to_convrot(args.input, args.output, device=args.device)
    else:
        # Default: prompt or convert v4.1-Small
        convert_checkpoint_to_convrot("Aratako/Irodori-TTS-v4.1-Small", args.output, device=args.device)


if __name__ == "__main__":
    main()
