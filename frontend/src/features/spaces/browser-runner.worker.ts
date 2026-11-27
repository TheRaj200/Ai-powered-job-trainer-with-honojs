import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import type { SampleResult } from '@interview-trainer/contracts';

type Request = { code: string; input: string; output: string };
const scope = self as unknown as {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
};
const normalize = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n$/, '');

// The WebAssembly memory cap is independent of QuickJS's allocator limit.
// Learner code only executes inside QuickJS, never in this worker's JS realm.
void newQuickJSWASMModuleFromVariant(
  newVariant(RELEASE_SYNC, {
    wasmLocation: wasmUrl,
    wasmMemory: new WebAssembly.Memory({ initial: 256, maximum: 1024 }),
  }),
)
  .then((module) => {
    scope.onmessage = ({ data }) => {
      if (
        !data ||
        typeof data.code !== 'string' ||
        data.code.length > 8000 ||
        typeof data.input !== 'string' ||
        data.input.length > 2000 ||
        typeof data.output !== 'string' ||
        data.output.length > 2000
      ) {
        scope.postMessage({ type: 'error', message: 'Invalid sample.' });
        return;
      }
      const runtime = module.newRuntime();
      runtime.setMemoryLimit(32 * 1024 * 1024);
      runtime.setMaxStackSize(256 * 1024);
      const deadline = performance.now() + 2000;
      let timedOut = false;
      let outputLimit = false;
      runtime.setInterruptHandler(() => {
        timedOut = performance.now() > deadline;
        return timedOut;
      });
      const vm = runtime.newContext();
      let stdout = '',
        stderr = '';
      try {
        const input = vm.newString(data.input);
        vm.setProp(vm.global, 'input', input);
        input.dispose();
        const emit = vm.newFunction('emit', (channel, text) => {
          // Bootstrap passes at most 8,001 characters, not arbitrary guest objects.
          const value = vm.getString(text);
          if (stdout.length + stderr.length + value.length > 8000) {
            outputLimit = true;
            return { error: vm.newError('Output limit exceeded.') };
          }
          if (vm.getString(channel) === 'error') stderr += value;
          else stdout += value;
          return vm.undefined;
        });
        vm.setProp(vm.global, '__emit', emit);
        emit.dispose();
        const setup = vm.evalCode(
          `(() => {
        const emit = globalThis.__emit;
        delete globalThis.__emit;
        const stringify = String;
        const cap = Function.prototype.call.bind(String.prototype.slice);
        const lines = input.split(/\\r?\\n/); let index = 0;
        globalThis.readline = () => index < lines.length ? lines[index++] : undefined;
        const write = (channel, values) => {
          let line = '';
          for (let i = 0; i < values.length; i++) {
            line += (i ? ' ' : '') + stringify(values[i]);
            if (line.length > 8000) break;
          }
          emit(channel, cap(line + '\\n', 0, 8001));
        };
        globalThis.console = Object.freeze({ log: (...args) => write('log', args), error: (...args) => write('error', args) });
        globalThis.print = console.log;
      })();`,
          'setup.js',
        );
        if (setup.error) {
          setup.dispose();
          throw new Error('INIT_FAILED');
        }
        setup.dispose();
        const evaluated = vm.evalCode(data.code, 'solution.js', { type: 'global' });
        const failed = !!evaluated.error;
        evaluated.dispose();
        const asyncPending = runtime.hasPendingJob();
        const result: SampleResult = {
          status: timedOut
            ? 'timeout'
            : failed || outputLimit || asyncPending
              ? 'runtime_error'
              : normalize(stdout) === normalize(data.output)
                ? 'passed'
                : 'wrong_output',
          stdout,
          stderr: timedOut
            ? 'Time limit exceeded (2 seconds).'
            : outputLimit
              ? 'Output limit exceeded (8,000 characters).'
              : asyncPending
                ? 'Use synchronous JavaScript. Async jobs are not supported by the browser runner.'
                : failed
                  ? 'JavaScript error. Check syntax, memory use and unsupported APIs (Node.js, DOM, network and timers are unavailable).'
                  : stderr,
        };
        scope.postMessage({ type: 'result', result });
      } catch {
        scope.postMessage({
          type: 'result',
          result: {
            status: 'runtime_error',
            stdout,
            stderr: 'Execution stopped. Check memory use or try a smaller input.',
          } satisfies SampleResult,
        });
      } finally {
        vm.dispose();
        runtime.dispose();
      }
    };
    scope.postMessage({ type: 'ready' });
  })
  .catch(() =>
    scope.postMessage({
      type: 'error',
      message: 'Browser runner could not load. Retry or check WebAssembly support.',
    }),
  );
