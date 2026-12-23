"""Floors from where players stood, on made-up samples."""
import pathlib
import sys
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))
from heights import build, storeys  # noqa: E402


def test_a_box_is_not_a_storey_but_a_balcony_is():
    assert storeys(Counter({20: 50, 21: 20, 32: 10})) == [20]        # 1.2 m up: a box at the edge of the cell
    assert storeys(Counter({20: 50, 60: 30})) == [20, 60]
    assert storeys(Counter({20: 100, 60: 2})) == [20]                # two samples aren't a floor


def test_floors_are_filled_up_to_the_walls_and_lone_heights_dropped():
    inside = {(r, c) for r in range(9) for c in range(9)} | {(0, 20)}
    seen = Counter({(r, c, 10): 9 for r in range(9) for c in range(9) if (r, c) not in {(4, 4), (8, 8)}})
    seen[4, 4, 90] = 9                                               # someone on a rope
    floors, share = build(seen, inside)
    assert floors[4, 4] == [10] and floors[8, 8] == [10]
    assert (0, 20) not in floors                                     # nothing measured on that side of the wall
    assert .9 < share < 1


def test_the_ground_carries_on_under_a_balcony():
    inside = {(r, c) for r in range(6) for c in range(6)}
    seen = Counter({(r, c, 0): 9 for r, c in inside if (r, c) != (3, 3)}) + Counter({(r, c, 40): 9 for r in range(2, 5) for c in range(2, 5)})
    floors, _ = build(seen, inside)
    assert floors[3, 3] == [0, 40]
