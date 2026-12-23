"""How pytest-xdist splits the tests between processes."""
from xdist.scheduler import LoadScopeScheduling

#: Their classes share something outside the test, so the whole file runs in one process.
WHOLE_FILES = ("tests/test_reloop_dev.py",)   # Vite's lock of the project


class ClassScheduling(LoadScopeScheduling):
    """A process per class (or per file, for loose functions), except in `WHOLE_FILES`."""

    def _split_scope(self, nodeid):
        file = nodeid.split("::", 1)[0]
        return file if file in WHOLE_FILES else super()._split_scope(nodeid)


def pytest_xdist_make_scheduler(config, log):
    return ClassScheduling(config, log)
