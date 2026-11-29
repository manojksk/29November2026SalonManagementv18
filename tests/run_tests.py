#!/usr/bin/env python3
"""
Run the Salon Manager regression suite.

Usage:
    python3 run_tests.py                  # run everything
    python3 run_tests.py billing          # only run tests whose file or
                                           # function name contains "billing"

Requires: pip install playwright && playwright install chromium
"""
import asyncio
import importlib
import os
import sys

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
TESTS_DIR = os.path.join(THIS_DIR, "tests")
sys.path.insert(0, TESTS_DIR)

import framework  # noqa: E402


def discover_and_import():
    for fname in sorted(os.listdir(TESTS_DIR)):
        if fname.startswith("test_") and fname.endswith(".py"):
            modname = fname[:-3]
            importlib.import_module(modname)


def main():
    discover_and_import()
    filter_str = sys.argv[1] if len(sys.argv) > 1 else None
    print(f"Discovered {len(framework._REGISTRY)} tests"
          + (f" (filtering to those matching '{filter_str}')" if filter_str else ""))
    print()
    ok = asyncio.run(framework.run_suite(filter_str))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
