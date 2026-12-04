"""Stand-alone job worker: `python -m sarjkarar.worker` (docker compose service 'worker')."""
from __future__ import annotations

import time

from .jobs import run_one


def main() -> None:
    print("sarjkarar worker: polling job table")
    while True:
        if not run_one():
            time.sleep(1.0)


if __name__ == "__main__":
    main()
