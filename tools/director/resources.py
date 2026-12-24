"""Conservative CPU inference budgets. Keep room for the renderer and other applications."""
import os
from pathlib import Path
import platform
import re
import subprocess

GIB = 1024 ** 3
# RAM budgets allow room for the renderer. Larger weights require an explicit opt-in.
MINIMUM_GIB = {"9b": 24, "4b": 8, "2b": 4}
STANDARD_THREADS = 4


def cpu_threads():
    return getattr(os, "process_cpu_count", os.cpu_count)() or 1


def _linux_memory():
    info = Path("/proc/meminfo").read_text()
    available = int(re.search(r"MemAvailable:\s+(\d+)", info)[1]) * 1024
    group = Path("/sys/fs/cgroup")
    limit = group / "memory.max"
    if limit.is_file():
        maximum = limit.read_text().strip()
        if maximum.isdecimal():
            available = min(available, max(0, int(maximum) - int((group / "memory.current").read_text())))
    return available


def available_gib():
    """Return an estimate of available RAM, excluding swap, or None if unsupported."""
    try:
        if platform.system() == "Linux":
            return _linux_memory() // GIB
        if platform.system() == "Windows":
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32),
                            ("total", ctypes.c_uint64), ("available", ctypes.c_uint64),
                            ("remaining", ctypes.c_uint64 * 5)]

            status = MemoryStatus()
            status.length = ctypes.sizeof(status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return status.available // GIB
        if platform.system() == "Darwin":
            stats = subprocess.check_output(["/usr/bin/vm_stat"], text=True, timeout=3, env=dict(os.environ, LC_ALL="C"))
            size = int(re.search(r"page size of (\d+)", stats)[1])
            pages = sum(int(re.search(rf"Pages {kind}:\s+(\d+)", stats)[1]) for kind in ("free", "inactive"))
            return size * pages // GIB
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        return None
    return None


def select_model(preference, memory, threads):
    choice = preference.strip().lower()
    if choice == "auto":
        standard = threads >= STANDARD_THREADS and (memory is None or memory >= MINIMUM_GIB["4b"])
        choice = "4b" if standard else "2b"
    if choice not in MINIMUM_GIB:
        raise ValueError("Elegí auto, 2b, 4b o 9b en EKIA_LOCAL_MODEL.")
    minimum = MINIMUM_GIB[choice]
    if memory is not None and memory < minimum:
        raise ValueError(f"Qwen3.5-{choice.upper()} requiere {minimum} GiB disponibles. Liberá RAM o elegí otro modelo.")
    return choice
