"""
process_memory.py - RAM / VRAM used by each inference engine's own processes.

System-wide numbers are meaningless on a PC that already runs a browser, a game or
other GPU apps, so the benchmark measures only the processes of the backend server:

- the server process tree is found from its PID (or the process listening on its port)
  and re-walked on every sample, because `speech serve` is started lazily;
- PyTorch = every python*.exe in the tree, speech.cpp = speech.exe;
- RAM  = working set (psutil rss) and private bytes;
- VRAM = Windows "GPU Process Memory(pid_*)\\Dedicated Usage" via PDH (works for CUDA
  and Vulkan alike; nvidia-smi reports N/A per process under WDDM).
"""

from __future__ import annotations

import ctypes
import sys
from typing import Dict, Iterable, List, Optional

try:
    import psutil  # type: ignore
except Exception:  # pragma: no cover - psutil missing
    psutil = None  # type: ignore

ENGINE_PROCESS_NAMES = {
    "pytorch": ("python.exe", "pythonw.exe", "python", "python3"),
    "speech_cpp": ("speech.exe", "speech"),
}

GB = 1024 ** 3


def find_listening_pid(port: int) -> Optional[int]:
    """PID of the process listening on 127.0.0.1:<port>, if any."""
    if psutil is None:
        return None
    try:
        for conn in psutil.net_connections(kind="tcp"):
            if conn.status == psutil.CONN_LISTEN and conn.laddr and conn.laddr.port == port and conn.pid:
                return int(conn.pid)
    except Exception:
        return None
    return None


def engine_of(process_name: str) -> Optional[str]:
    name = process_name.lower()
    for engine, names in ENGINE_PROCESS_NAMES.items():
        if name in names:
            return engine
    return None


# ==============================================================================
# Windows PDH: per-process dedicated GPU memory
# ==============================================================================

class _PdhFmtCounterValue(ctypes.Structure):
    _fields_ = [("CStatus", ctypes.c_ulong), ("largeValue", ctypes.c_longlong)]


class _PdhFmtCounterValueItem(ctypes.Structure):
    _fields_ = [("szName", ctypes.c_wchar_p), ("FmtValue", _PdhFmtCounterValue)]


PDH_FMT_LARGE = 0x00000400
PDH_MORE_DATA = 0x800007D2


class PdhCounterArray:
    """One wildcard PDH counter (e.g. '\\GPU Process Memory(*)\\Dedicated Usage')."""

    def __init__(self, path: str) -> None:
        self.ok = False
        if sys.platform != "win32":
            return
        try:
            self._pdh = ctypes.WinDLL("pdh.dll")
            self._query = ctypes.c_void_p()
            self._counter = ctypes.c_void_p()
            if self._pdh.PdhOpenQueryW(None, None, ctypes.byref(self._query)) != 0:
                return
            if self._pdh.PdhAddEnglishCounterW(self._query, ctypes.c_wchar_p(path), None, ctypes.byref(self._counter)) != 0:
                return
            self.ok = True
        except Exception:
            self.ok = False

    def read(self) -> Dict[str, int]:
        """instance name -> value (bytes). Empty dict on any failure."""
        if not self.ok:
            return {}
        try:
            if self._pdh.PdhCollectQueryData(self._query) != 0:
                return {}
            size = ctypes.c_ulong(0)
            count = ctypes.c_ulong(0)
            status = self._pdh.PdhGetFormattedCounterArrayW(
                self._counter, PDH_FMT_LARGE, ctypes.byref(size), ctypes.byref(count), None
            ) & 0xFFFFFFFF
            if status != PDH_MORE_DATA or size.value == 0:
                return {}
            buf = (ctypes.c_byte * size.value)()
            status = self._pdh.PdhGetFormattedCounterArrayW(
                self._counter, PDH_FMT_LARGE, ctypes.byref(size), ctypes.byref(count), buf
            )
            if status != 0:
                return {}
            items = ctypes.cast(buf, ctypes.POINTER(_PdhFmtCounterValueItem))
            out: Dict[str, int] = {}
            for i in range(count.value):
                item = items[i]
                if item.FmtValue.CStatus in (0, 1):  # PDH_CSTATUS_VALID_DATA / NEW_DATA
                    out[item.szName] = out.get(item.szName, 0) + int(item.FmtValue.largeValue)
            return out
        except Exception:
            return {}

    def close(self) -> None:
        if self.ok:
            try:
                self._pdh.PdhCloseQuery(self._query)
            except Exception:
                pass
            self.ok = False


def vram_by_pid(values: Dict[str, int]) -> Dict[int, int]:
    """'pid_1234_luid_0x..._phys_0' -> {1234: bytes} (summed over adapters)."""
    out: Dict[int, int] = {}
    for name, value in values.items():
        if not name.startswith("pid_"):
            continue
        try:
            pid = int(name.split("_")[1])
        except (IndexError, ValueError):
            continue
        out[pid] = out.get(pid, 0) + value
    return out


# ==============================================================================
# Engine sampler
# ==============================================================================

class EngineMemorySampler:
    """Samples RAM / VRAM of each engine's processes under one server root PID."""

    def __init__(self, root_pid: Optional[int]) -> None:
        self.root_pid = root_pid
        self._gpu = PdhCounterArray(r"\GPU Process Memory(*)\Dedicated Usage")
        self._procs: Dict[int, "psutil.Process"] = {}

    @property
    def available(self) -> bool:
        return psutil is not None and self.root_pid is not None and psutil.pid_exists(self.root_pid)

    @property
    def vram_available(self) -> bool:
        return self._gpu.ok

    def _tree(self) -> List["psutil.Process"]:
        if not self.available:
            return []
        try:
            root = self._procs.get(self.root_pid) or psutil.Process(self.root_pid)
            procs = [root] + root.children(recursive=True)
        except Exception:
            return []
        # Reuse Process objects so psutil caches stay valid
        fresh: Dict[int, "psutil.Process"] = {}
        for p in procs:
            fresh[p.pid] = self._procs.get(p.pid, p)
        self._procs = fresh
        return list(fresh.values())

    def engine_pids(self) -> Dict[str, List[int]]:
        out: Dict[str, List[int]] = {engine: [] for engine in ENGINE_PROCESS_NAMES}
        for p in self._tree():
            try:
                engine = engine_of(p.name())
            except Exception:
                continue
            if engine:
                out[engine].append(p.pid)
        return out

    def sample(self, read_vram: bool = True) -> Dict[str, Dict[str, Optional[float]]]:
        """{engine: {ram_gb, private_gb, vram_gb, processes}} for every known engine."""
        vram = vram_by_pid(self._gpu.read()) if (read_vram and self._gpu.ok) else {}
        result: Dict[str, Dict[str, Optional[float]]] = {}
        for engine, pids in self.engine_pids().items():
            ram = private = 0
            seen = 0
            for pid in pids:
                proc = self._procs.get(pid)
                if proc is None:
                    continue
                try:
                    info = proc.memory_info()
                except Exception:
                    continue
                seen += 1
                ram += int(getattr(info, "rss", 0))
                private += int(getattr(info, "private", 0) or getattr(info, "uss", 0) or 0)
            vram_bytes = sum(vram.get(pid, 0) for pid in pids)
            result[engine] = {
                "ram_gb": round(ram / GB, 3) if seen else 0.0,
                "private_gb": round(private / GB, 3) if seen else 0.0,
                "vram_gb": (round(vram_bytes / GB, 3) if self._gpu.ok and read_vram else None),
                "processes": float(seen),
            }
        return result

    def close(self) -> None:
        self._gpu.close()


def adapter_dedicated_gb() -> Dict[str, float]:
    """Per-adapter dedicated usage (validation helper)."""
    arr = PdhCounterArray(r"\GPU Adapter Memory(*)\Dedicated Usage")
    try:
        return {k: round(v / GB, 3) for k, v in arr.read().items()}
    finally:
        arr.close()


def sum_engine(samples: Iterable[Dict[str, Dict[str, Optional[float]]]], engine: str, key: str) -> List[float]:
    return [s[engine][key] for s in samples if s.get(engine, {}).get(key) is not None]  # type: ignore[index]
