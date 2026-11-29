"""
Lightweight test framework for the Salon Manager regression suite.

Written in raw Playwright (not pytest-playwright) because pytest-playwright
wasn't available to install and verify against in the environment this
suite was built in. Test functions are written in a style that reads like
pytest (test_*.py files, test_* functions, plain `assert` statements) so
migrating to real pytest + pytest-playwright later is a small, mechanical
change -- see README.md for exactly what that migration looks like.
"""
import asyncio
import os
import shutil
import socket
import subprocess
import sys
import time
import traceback

from playwright.async_api import async_playwright

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(THIS_DIR)  # framework.py lives in tests/; server.py lives one level up
SERVER_PY = os.path.join(PROJECT_ROOT, "server.py")
STATIC_HTML = os.path.join(PROJECT_ROOT, "salon-manager-remote.html")
DATA_ROOT = os.path.join(PROJECT_ROOT, ".test-data")

# Playwright needs a browser binary. If you've run `playwright install chromium`
# normally, leave CHROME_PATH unset and Playwright will find it itself.
CHROME_PATH = os.environ.get("CHROME_PATH") or None


def _free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("", 0))
    port = s.getsockname()[1]
    s.close()
    return port


class LiveServer:
    """Starts a real server.py against a fresh, isolated data directory.
    Each test FILE gets its own LiveServer (and therefore its own database),
    so tests within a file can build on each other's state (seed once, run
    several checks) without leaking into other test files."""

    def __init__(self, data_dir_name):
        self.port = _free_port()
        self.data_dir = os.path.join(DATA_ROOT, data_dir_name)
        self.process = None

    def start(self):
        if os.path.exists(self.data_dir):
            shutil.rmtree(self.data_dir)
        os.makedirs(self.data_dir, exist_ok=True)
        self.process = subprocess.Popen(
            [sys.executable, SERVER_PY, "--port", str(self.port),
             "--data-dir", self.data_dir, "--static-file", STATIC_HTML],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        # wait for it to actually accept connections instead of a fixed sleep
        for _ in range(50):
            if self.process.poll() is not None:
                out = self.process.stdout.read().decode(errors="replace")
                raise RuntimeError(f"server.py exited early (code {self.process.returncode}):\n{out}")
            try:
                s = socket.create_connection(("localhost", self.port), timeout=0.2)
                s.close()
                return
            except OSError:
                time.sleep(0.1)
        raise RuntimeError(f"server.py did not start on port {self.port} within 5s")

    def stop(self):
        if self.process:
            self.process.kill()
            self.process.wait(timeout=5)

    @property
    def url(self):
        return f"http://localhost:{self.port}"


# ---------------------------------------------------------------- runner --
_REGISTRY = []  # (module_name, test_name, fn)


def register(module_name, name, fn):
    _REGISTRY.append((module_name, name, fn))


def test(fn):
    """Decorator: @test on an async function registers it into the suite.
    The module name (used to group tests sharing one server) is taken from
    the file the test is defined in, e.g. test_customers.py -> 'customers'."""
    import inspect
    module = inspect.getmodule(fn)
    raw_name = os.path.splitext(os.path.basename(module.__file__))[0] if module else "misc"
    module_name = raw_name[5:] if raw_name.startswith("test_") else raw_name
    register(module_name, fn.__name__, fn)
    return fn


async def _run_one(browser, server, fn):
    context = await browser.new_context(timezone_id="Asia/Kolkata")  # matches a real salon computer
    page = await context.new_page()
    console_errors = []
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" and "favicon" not in msg.text and "404" not in msg.text else None)
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    try:
        await fn(page, server)
        return True, None
    except AssertionError as e:
        return False, f"ASSERTION FAILED: {e}"
    except Exception as e:
        return False, f"ERROR: {e}\n{traceback.format_exc()}"
    finally:
        await context.close()


async def run_suite(filter_str=None):
    launch_kwargs = {}
    if CHROME_PATH:
        launch_kwargs["executable_path"] = CHROME_PATH

    passed, failed = [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(**launch_kwargs)
        current_module = None
        server = None
        try:
            for module_name, name, fn in _REGISTRY:
                full_name = f"{module_name}::{name}"
                if filter_str and filter_str not in full_name:
                    continue
                if module_name != current_module:
                    if server:
                        server.stop()
                    server = LiveServer(module_name)
                    server.start()
                    current_module = module_name
                ok, err = await _run_one(browser, server, fn)
                if ok:
                    print(f"  \033[92mPASS\033[0m  {full_name}")
                    passed.append(full_name)
                else:
                    print(f"  \033[91mFAIL\033[0m  {full_name}\n        {err}")
                    failed.append((full_name, err))
        finally:
            if server:
                server.stop()
            await browser.close()

    print("\n" + "=" * 60)
    print(f"{len(passed)} passed, {len(failed)} failed, {len(passed) + len(failed)} total")
    if failed:
        print("\nFailed tests:")
        for name, err in failed:
            print(f"  - {name}")
    print("=" * 60)
    return len(failed) == 0
