#!/usr/bin/env python3
"""Tests for the tmux launcher: the passthrough rewrite, when it applies, and how it runs Claude Code."""
import importlib.util
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


launcher = load("claude_tmux", ROOT / "claude-tmux.py")
TRANSMIT = b"\x1b_Ga=T,U=1,q=2,f=100,i=7,c=4,r=2,m=1;QUJD\x1b\\"
WRAPPED = b"\x1bPtmux;\x1b\x1b_Ga=T,U=1,q=2,f=100,i=7,c=4,r=2,m=1;QUJD\x1b\x1b\\\x1b\\"


def feed_in_pieces(data, size):
    output = launcher.PassthroughFilter()
    pieces = [output.feed(data[start : start + size]) for start in range(0, len(data), size)]
    return b"".join(pieces) + output.finish()


class PassthroughFilterTests(unittest.TestCase):
    def test_a_kitty_command_is_wrapped_and_its_escapes_doubled(self):
        self.assertEqual(launcher.PassthroughFilter().feed(b"a" + TRANSMIT + b"b"), b"a" + WRAPPED + b"b")

    def test_every_split_point_gives_the_same_output(self):
        # A pty read can end anywhere: inside ESC _ G, inside the payload, between ESC and backslash of its end.
        stream = b"\x1b[1mbold\x1b[0m" + TRANSMIT + b"\x1b_Gm=0,q=2;REVG\x1b\\\x1b[38;5;7m\xf4\x8e\xbb\xae\x1b[39m"
        whole = feed_in_pieces(stream, len(stream))
        for size in range(1, len(stream) + 1):
            self.assertEqual(feed_in_pieces(stream, size), whole, f"pieces of {size}")

        self.assertEqual(whole.count(b"\x1bPtmux;"), 2)

    def test_only_a_kitty_command_standing_alone_is_rewritten(self):
        # Inside tmux passthrough a doubled ESC is content, so an already-wrapped command, kitty or not, is left as it
        # is; so are control strings whose text only looks like a kitty command.
        untouched = [
            WRAPPED,
            launcher.passthrough(b"\x1b]99;i=1;done\x1b\\"),
            b"\x1bPtmux;\x1b\x1b]52;c;YQ==\x07\x1b\\",
            b"\x1b]0;_Gtitle\x07",
            b"\x1b_Xother _G content\x1b\\",
            b"\x1bP1$r_G\x1b\\",
        ]
        for stream in untouched:
            for size in range(1, len(stream) + 1):
                self.assertEqual(feed_in_pieces(stream, size), stream, f"{stream!r} in pieces of {size}")

    def test_an_aborted_string_hands_its_escape_back_to_the_parser(self):
        # An ESC that neither doubles nor ends the string aborts it, and the kitty command it starts is still seen.
        stream = b"\x1b]0;title" + TRANSMIT
        self.assertEqual(feed_in_pieces(stream, len(stream)), b"\x1b]0;title" + WRAPPED)

    def test_other_escape_sequences_pass_untouched_and_without_delay(self):
        output = launcher.PassthroughFilter()
        self.assertEqual(output.feed(b"\x1b]0;title\x07\x1b[2J"), b"\x1b]0;title\x07\x1b[2J")
        self.assertEqual(output.feed(b"tail\x1b"), b"tail")
        self.assertEqual(output.feed(b"[0m"), b"\x1b[0m")
        self.assertEqual(output.feed(b"\x1b["), b"\x1b[")

    def test_a_command_over_the_limit_passes_as_it_came_whatever_the_read_size(self):
        # The decision rests on the command's whole length, so every split of the same stream agrees.
        command = b"\x1b_Gm=1;" + b"A" * (launcher.MAX_HELD_BYTES - 7) + b"B\x1b\\"
        stream = command + b"after" + TRANSMIT
        for size in (65536, len(command) - 2, len(command) - 1, len(command), len(stream)):
            self.assertEqual(feed_in_pieces(stream, size), command + b"after" + WRAPPED, f"pieces of {size}")

    def test_a_command_at_the_limit_is_still_wrapped(self):
        command = b"\x1b_Gm=1;" + b"A" * (launcher.MAX_HELD_BYTES - 9) + b"\x1b\\"
        self.assertEqual(len(command), launcher.MAX_HELD_BYTES)
        self.assertEqual(feed_in_pieces(command, 65536), launcher.passthrough(command))

    def test_whatever_is_held_when_the_stream_ends_is_kept(self):
        for tail in (b"\x1b", b"\x1b_", b"\x1b_Gunfinished", b"\x1b]0;open"):
            self.assertEqual(feed_in_pieces(b"tail" + tail, 1), b"tail" + tail, tail)


class WriteAllTests(unittest.TestCase):
    def test_a_short_write_is_finished(self):
        written = []

        def two_at_a_time(_, data):
            written.append(bytes(data[:2]))
            return min(2, len(data))

        with patch.object(launcher.os, "write", two_at_a_time):
            launcher.write_all(1, b"abcdef")

        self.assertEqual(b"".join(written), b"abcdef")


class ShouldWrapTests(unittest.TestCase):
    def answers(self, passthrough="on", client="kitty SonicTerm 1.4.0", refreshed="", session=""):
        asked = []
        replies = {
            ("display-message", "-p", "#{allow-passthrough}"): passthrough,
            ("display-message", "-p", "#{client_termtype}"): client,
            ("show-options", "-Av", "update-environment"): refreshed,
            ("show-environment", "TERM_PROGRAM"): session,
        }

        def ask(command, arguments):
            asked.append(command)
            return replies[tuple(arguments)]

        return ask, asked

    def test_wraps_in_tmux_with_passthrough_for_an_image_terminal(self):
        for client in ("kitty SonicTerm 1.4.0", "kitty(0.42.1)", "ghostty 1.3.1", "Ghostty 1.2.0"):
            ask, _ = self.answers(client=client)
            self.assertTrue(launcher.should_wrap({"TMUX": "/tmp/tmux-501/default,1,0"}, True, ask), client)

        ask, _ = self.answers(passthrough="all")
        self.assertTrue(launcher.should_wrap({"TMUX": "/tmp/tmux-501/default,1,0"}, True, ask))

    def test_leaves_everything_else_alone(self):
        # The pane's effective passthrough decides: a window set to off under a global on reads off here.
        tmux = {"TMUX": "/tmp/tmux-501/default,1,0"}
        cases = [
            ({}, True, self.answers()[0]),
            (tmux, False, self.answers()[0]),
            (tmux, True, self.answers(passthrough="off")[0]),
            (tmux, True, self.answers(passthrough="")[0]),
            (tmux, True, self.answers(client="iTerm2 3.5.4")[0]),
            (tmux, True, self.answers(client="WezTerm 20240203")[0]),
            (tmux, True, self.answers(client="")[0]),
        ]
        for env, interactive, ask in cases:
            self.assertFalse(launcher.should_wrap(env, interactive, ask))

    def test_without_a_client_type_only_a_refreshed_session_terminal_counts(self):
        # RMUX keeps no XTVERSION for its client. Its session TERM_PROGRAM names the attached terminal only when
        # update-environment copies it from every client that attaches; otherwise it is the one the session began in.
        rmux = {"TMUX": "/private/tmp/rmux-501/default,37545,0"}
        refreshed = "DISPLAY\nKRB5CCNAME\nSSH_ASKPASS\nTERM_PROGRAM"
        ask, _ = self.answers(client="", refreshed=refreshed, session="TERM_PROGRAM=SonicTerm")
        self.assertTrue(launcher.should_wrap(rmux, True, ask))
        ask, _ = self.answers(client="", refreshed="DISPLAY\nSSH_ASKPASS", session="TERM_PROGRAM=SonicTerm")
        self.assertFalse(launcher.should_wrap(rmux, True, ask))
        ask, _ = self.answers(client="", refreshed=refreshed, session="TERM_PROGRAM=iTerm.app")
        self.assertFalse(launcher.should_wrap(rmux, True, ask))
        ask, _ = self.answers(client="", refreshed=refreshed, session="-TERM_PROGRAM")
        self.assertFalse(launcher.should_wrap(rmux, True, ask))
        ask, _ = self.answers(client="iTerm2 3.5.4", refreshed=refreshed, session="TERM_PROGRAM=SonicTerm")
        self.assertFalse(launcher.should_wrap(rmux, True, ask))

    def test_tmux_never_falls_back_to_the_session_terminal(self):
        # tmux 3.3 and later always report the client; an empty report is an unknown client, never a stale guess.
        tmux = {"TMUX": "/private/tmp/tmux-501/default,1,0"}
        ask, _ = self.answers(client="", refreshed="TERM_PROGRAM", session="TERM_PROGRAM=SonicTerm")
        self.assertFalse(launcher.should_wrap(tmux, True, ask))

    def test_asks_rmux_for_an_rmux_session(self):
        ask, asked = self.answers()
        self.assertTrue(launcher.should_wrap({"TMUX": "/private/tmp/rmux-501/default,37545,0"}, True, ask))
        self.assertEqual(set(asked), {"rmux"})
        ask, asked = self.answers()
        launcher.should_wrap({"TMUX": "/private/tmp/tmux-501/default,1,0"}, True, ask)
        self.assertEqual(set(asked), {"tmux"})

    def test_a_missing_multiplexer_answers_nothing(self):
        self.assertEqual(launcher.ask_multiplexer("mermaid-tty-no-such-multiplexer", ["show-options"]), "")


class SessionTests(unittest.TestCase):
    def relay(self, script, input_data=None, started=lambda session, stdin: None):
        # The session's own relay, over pipes, around a real child in a pty; signal handlers are put back after.
        # Input stays open unless input_data is given, which is written and then ended. started gets the session and
        # its input's write end, if open, before the relay begins. A session that hangs is killed, so its test fails.
        saved = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT)}
        stdin_read, stdin_write = os.pipe()
        # A file, not a pipe, so output of any size is written without a reader.
        output = tempfile.TemporaryFile()
        self.addCleanup(output.close)
        if input_data is not None:
            os.write(stdin_write, input_data)
            os.close(stdin_write)
            stdin_write = None

        try:
            session = launcher.Session([sys.executable, "-c", script], stdin=stdin_read, stdout=output.fileno())
            watchdog = threading.Timer(30, launcher.send, (session.pid, signal.SIGKILL))
            watchdog.daemon = True
            watchdog.start()
            started(session, stdin_write)
            session.relay()
            os.write(output.fileno(), session.output.finish())
            if session.status is None:
                session.reap()

            output.seek(0)
            return session.status, output.read()
        finally:
            if stdin_write is not None:
                os.close(stdin_write)

            watchdog.cancel()
            watchdog.join()
            for number, handler in saved.items():
                signal.signal(number, handler)

    def test_output_held_when_the_child_exits_is_written(self):
        status, output = self.relay("import os; os.write(1, b'tail\\x1b_Gunfinished')")
        self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        self.assertTrue(output.endswith(b"tail\x1b_Gunfinished"), output)

    def test_end_of_input_hangs_up_on_a_child_waiting_to_read(self):
        # Whatever the child already read and whatever mode its terminal is in, the end of input hangs it up.
        for script in ("import sys; sys.stdin.read()", "import sys, tty; tty.setraw(0); sys.stdin.read()"):
            status, _ = self.relay(script, input_data=b"hello")
            self.assertTrue(os.WIFSIGNALED(status), script)
            self.assertEqual(os.WTERMSIG(status), signal.SIGHUP, script)

    def test_output_written_right_before_the_end_is_never_lost(self):
        # The launcher is slow to read, so all of it is still in the pty when Claude Code ends.
        select = launcher.select.select

        def slow_select(*arguments):
            time.sleep(0.1)
            return select(*arguments)

        for _ in range(5):
            with patch.object(launcher.select, "select", slow_select):
                _, output = self.relay("import os; os.write(1, b'x' * 500 + b'last')")

            self.assertTrue(output.endswith(b"last"), output)

    def test_a_kitty_command_from_the_child_comes_out_wrapped(self):
        _, output = self.relay("import os; os.write(1, b'\\x1b_Ga=T;QUJD\\x1b\\\\')")
        self.assertIn(launcher.passthrough(b"\x1b_Ga=T;QUJD\x1b\\"), output)

    def test_input_past_what_the_pty_holds_never_blocks_the_output(self):
        # The child redraws after each read, so it stops reading while its own output waits to be read.
        size = 300_000
        script = (
            "import os, tty\ntty.setraw(0)\nos.write(1, b'ready')\nleft = " + str(size) + "\n"
            "while left > 0:\n    left -= len(os.read(0, 1024))\n    os.write(1, b'.' * 4096)\n"
        )

        def paste(_, stdin):
            # A pipe holds less than this, so it is written from a thread, once the child's terminal is raw.
            def write():
                time.sleep(1)
                launcher.write_all(stdin, b"x" * size)

            threading.Thread(target=write, daemon=True).start()

        status, output = self.relay(script, started=paste)
        self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        self.assertGreaterEqual(output.count(b"."), size)

    def test_a_signal_sent_to_the_launcher_reaches_claude_code(self):
        script = (
            "import os, signal, sys, time; signal.signal(signal.SIGTERM, lambda *_: sys.exit(7)); "
            "os.kill(int(sys.stdin.readline()), signal.SIGTERM); time.sleep(20)"
        )

        def name_the_launcher(_, stdin):
            os.write(stdin, f"{os.getpid()}\n".encode())

        status, _ = self.relay(script, started=name_the_launcher)
        self.assertEqual(os.waitstatus_to_exitcode(status), 7)

    def test_a_background_process_that_keeps_writing_does_not_keep_the_launcher(self):
        script = (
            "import os, signal, time\nif os.fork() == 0:\n    signal.signal(signal.SIGHUP, signal.SIG_IGN)\n"
            "    end = time.time() + 20\n    while time.time() < end:\n        os.write(1, b'.')\n        time.sleep(0.02)\n"
        )
        began = time.monotonic()
        status, _ = self.relay(script)
        self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        self.assertLess(time.monotonic() - began, 15)


class SuspendTests(SessionTests):
    def suspend(self, script):
        # The launcher's own stop is recorded instead of taken, standing in for the shell's fg: each entry is what had
        # reached the terminal by then.
        written = []
        stops = []
        kill = os.kill
        write_all = launcher.write_all

        def kill_except_self(pid, number):
            if pid == os.getpid() and number == signal.SIGTSTP:
                stops.append(b"".join(written))
            else:
                kill(pid, number)

        def record(fd, data):
            written.append(bytes(data))
            write_all(fd, data)

        with patch.object(launcher.os, "kill", kill_except_self), patch.object(launcher, "write_all", record):
            _, output = self.relay(script)

        return stops, output

    def test_claude_code_suspends_as_it_does_under_a_shell(self):
        # SIGTSTP is what Ctrl-Z sends: unlike SIGSTOP, the kernel discards it in a process group nothing can resume.
        script = "import os, signal; os.kill(os.getpid(), signal.SIGTSTP); os.write(1, b'resumed')"
        stops, output = self.suspend(script)
        self.assertEqual(len(stops), 1)
        self.assertNotIn(b"resumed", stops[0])
        self.assertTrue(output.endswith(b"resumed"), output)

    def test_a_stop_before_the_relay_begins_is_followed(self):
        # Claude Code may stop before this launcher watches for it; the launcher's own start is held up here.
        fork = launcher.pty.fork

        def slow_fork():
            pid, fd = fork()
            if pid:
                time.sleep(0.5)

            return pid, fd

        with patch.object(launcher.pty, "fork", slow_fork):
            stops, output = self.suspend("import os, signal; os.kill(os.getpid(), signal.SIGTSTP); os.write(1, b'on')")

        self.assertEqual(len(stops), 1)
        self.assertTrue(output.endswith(b"on"), output)

    def test_claude_code_killed_while_suspended_ends_the_launcher_the_same_way(self):
        kill = os.kill

        def kill_the_child(pid, number):
            if pid == os.getpid() and number == signal.SIGTSTP:
                kill(int(child.read_text()), signal.SIGKILL)
            else:
                kill(pid, number)

        with tempfile.TemporaryDirectory() as directory, patch.object(launcher.os, "kill", kill_the_child):
            child = Path(directory) / "pid"
            status, _ = self.relay(
                f"import os, signal; open({str(child)!r}, 'w').write(str(os.getpid())); os.kill(os.getpid(), signal.SIGTSTP)"
            )

        self.assertEqual(os.waitstatus_to_exitcode(status), -signal.SIGKILL)

    def test_an_exit_code_is_kept_when_sigchld_was_ignored(self):
        saved = signal.signal(signal.SIGCHLD, signal.SIG_IGN)
        try:
            status, _ = self.relay("import sys; sys.exit(37)")
        finally:
            signal.signal(signal.SIGCHLD, saved)

        self.assertEqual(os.waitstatus_to_exitcode(status), 37)

    def test_input_dropped_by_a_stop_is_not_waited_for(self):
        # Handing the terminal back drops the input not yet read. With a stop and a key ready together, the launcher must
        # look again rather than read a terminal that is empty now.
        kill = os.kill
        stdin = []

        def type_a_key(session, write_end):
            stdin.append(session.stdin)
            os.write(write_end, b"x")
            time.sleep(0.5)

        def drop_input(pid, number):
            if pid == os.getpid() and number == signal.SIGTSTP:
                os.read(stdin[0], 1)
            else:
                kill(pid, number)

        with patch.object(launcher.os, "kill", drop_input):
            script = "import os, signal; os.kill(os.getpid(), signal.SIGTSTP); os.write(1, b'on')"
            status, output = self.relay(script, started=type_a_key)

        self.assertEqual(os.waitstatus_to_exitcode(status), 0)
        self.assertTrue(output.endswith(b"on"), output)

    def test_claude_code_is_hung_up_when_its_suspended_launcher_is_killed(self):
        # As a shell that exits does to its stopped jobs: nothing is left stopped with no one to continue it.
        script = "import os, signal, sys; print(os.getpid(), flush=True); os.kill(os.getpid(), signal.SIGTSTP)"
        driver = (
            "import importlib.util, os, signal, sys\n"
            "spec = importlib.util.spec_from_file_location('l', sys.argv[1])\n"
            "module = importlib.util.module_from_spec(spec)\nspec.loader.exec_module(module)\n"
            "module.Session.suspend = lambda self: (self.drain(0.1), os.kill(os.getpid(), signal.SIGKILL))\n"
            "module.Session([sys.executable, '-c', sys.argv[2]], stdin=os.pipe()[0], stdout=1).relay()\n"
        )
        run = subprocess.run(
            [sys.executable, "-c", driver, str(ROOT / "claude-tmux.py"), script], capture_output=True, timeout=60
        )
        self.assertEqual(run.returncode, -signal.SIGKILL)
        claude = int(run.stdout.split()[0])
        for _ in range(100):
            try:
                os.kill(claude, 0)
            except ProcessLookupError:
                return

            time.sleep(0.05)

        os.kill(claude, signal.SIGKILL)
        self.fail("Claude Code outlived its launcher")

    def test_what_claude_code_wrote_before_it_stopped_is_shown_before_the_shell_is(self):
        restore = b"\x1b[?1049l\x1b[?25h"
        script = (
            f"import os, signal; os.write(1, b'x' * 4096 + {restore!r}); os.kill(os.getpid(), signal.SIGTSTP); "
            "os.write(1, b'resumed')"
        )
        for _ in range(5):
            stops, _ = self.suspend(script)
            self.assertTrue(stops[0].endswith(restore), stops[0][-40:])

    def test_a_command_split_by_a_stop_is_still_wrapped(self):
        # The stop hands the terminal back but keeps the half-read command, so its end after fg completes it.
        script = (
            "import os, signal; os.write(1, b'\\x1b_Ga=T;QU'); os.kill(os.getpid(), signal.SIGSTOP); "
            "os.write(1, b'JD\\x1b\\\\')"
        )
        stops, output = self.suspend(script)
        self.assertEqual(len(stops), 1)
        self.assertIn(launcher.passthrough(b"\x1b_Ga=T;QUJD\x1b\\"), output)


class ExitLikeTests(unittest.TestCase):
    def test_the_launcher_ends_as_claude_code_ended(self):
        driver = (
            "import importlib.util, sys; spec = importlib.util.spec_from_file_location('l', sys.argv[1]); "
            "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); "
            "module.exit_like(int(sys.argv[2]))"
        )
        script = str(ROOT / "claude-tmux.py")
        exited_3 = 3 << 8
        killed_by_term = signal.SIGTERM
        self.assertEqual(subprocess.run([sys.executable, "-c", driver, script, str(exited_3)]).returncode, 3)
        self.assertEqual(
            subprocess.run([sys.executable, "-c", driver, script, str(killed_by_term)]).returncode, -signal.SIGTERM
        )

    def test_a_signal_the_launcher_was_started_with_blocked_still_ends_it(self):
        driver = (
            "import importlib.util, signal, sys; spec = importlib.util.spec_from_file_location('l', sys.argv[1]); "
            "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); "
            "signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM}); module.exit_like(int(signal.SIGTERM))"
        )
        run = subprocess.run([sys.executable, "-c", driver, str(ROOT / "claude-tmux.py")])
        self.assertEqual(run.returncode, -signal.SIGTERM)

    def test_the_launcher_ends_by_sigkill_when_claude_code_was_killed(self):
        driver = (
            "import importlib.util, sys; spec = importlib.util.spec_from_file_location('l', sys.argv[1]); "
            "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); "
            "module.exit_like(int(sys.argv[2]))"
        )
        script = str(ROOT / "claude-tmux.py")
        run = subprocess.run([sys.executable, "-c", driver, script, str(signal.SIGKILL)], capture_output=True)
        self.assertEqual(run.returncode, -signal.SIGKILL)
        self.assertEqual(run.stderr, b"")


if __name__ == "__main__":
    unittest.main()
