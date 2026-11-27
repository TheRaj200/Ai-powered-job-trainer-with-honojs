import { sampleResultSchema, type SampleResult } from '@interview-trainer/contracts';

function runSample(
  code: string,
  sample: { input: string; output: string },
  signal: AbortSignal,
): Promise<SampleResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Run cancelled.'));
      return;
    }
    const worker = new Worker(new URL('./browser-runner.worker.ts', import.meta.url), {
      type: 'module',
    });
    let settled = false;
    let ready = false;
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    const fail = (message: string) => {
      if (settled) return;
      cleanup();
      reject(new Error(message));
    };
    const finish = (result: SampleResult) => {
      if (settled) return;
      cleanup();
      resolve(result);
    };
    const cancel = () => fail('Run cancelled. Your code is unchanged.');
    signal.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => fail('Browser runner took too long to load. Try again.'), 15000);
    worker.onerror = (event) => {
      event.preventDefault();
      fail('Browser runner stopped. Your code is unchanged; try again.');
    };
    worker.onmessageerror = () => fail('Could not read the browser result. Try again.');
    worker.onmessage = ({ data }) => {
      if (settled) return;
      if (data?.type === 'ready' && !ready) {
        ready = true;
        clearTimeout(timer);
        // Independent watchdog also covers engine operations that do not yield to interrupts.
        timer = setTimeout(
          () =>
            finish({
              status: 'timeout',
              stdout: '',
              stderr: 'Execution exceeded the browser time limit.',
            }),
          3000,
        );
        worker.postMessage({ code, ...sample });
      } else if (data?.type === 'result' && ready) {
        const parsed = sampleResultSchema.safeParse(data.result);
        if (parsed.success) finish(parsed.data);
        else fail('Invalid browser execution result.');
      } else if (data?.type === 'error')
        fail('Browser runner could not load. Check WebAssembly support and try again.');
    };
  });
}
export async function runBrowserSamples(
  code: string,
  samples: { input: string; output: string }[],
  signal: AbortSignal,
  onProgress: (sample: number) => void,
) {
  if (!code.trim() || code.length > 8000 || samples.length < 1 || samples.length > 5)
    throw new Error('Use 1–5 samples and up to 8,000 code characters.');
  const results: SampleResult[] = [];
  for (let index = 0; index < samples.length; index++) {
    if (signal.aborted) throw new Error('Run cancelled. Your code is unchanged.');
    onProgress(index + 1);
    results.push(await runSample(code, samples[index]!, signal));
  }
  return results;
}
