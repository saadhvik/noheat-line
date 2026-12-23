import sys

sys.path.insert(0, "eval")
from quiet import quiet_enough


def test_a_run_is_kept_only_when_the_computer_was_idle():
    assert quiet_enough([7, 5, 9, 30, 8, 6, 7, 95, 6, 8])
    assert not quiet_enough([7, 5, 9, 95, 99, 100, 7, 6, 8, 7])  # a job arrived for part of it
    assert not quiet_enough([45] * 10)
    assert not quiet_enough([])
