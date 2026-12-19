declare module 'node:test' {
  export interface TestContext {
    name: string;
    skip(message?: string): void;
  }

  export type TestFn = (t: TestContext) => void | Promise<void>;

  const test: (name: string, fn: TestFn) => Promise<void>;
  export default test;
}

declare module 'node:assert/strict' {
  export interface AssertStrict {
    ok(value: unknown, message?: string | Error): asserts value;
    equal<T>(actual: unknown, expected: T, message?: string | Error): void;
    notEqual<T>(actual: T, expected: unknown, message?: string | Error): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string | Error): void;
    throws(
      fn: () => unknown,
      error?: RegExp | Error | ((err: unknown) => boolean),
      message?: string | Error,
    ): void;
    rejects(
      fn: (() => Promise<unknown>) | Promise<unknown>,
      error?: RegExp | Error | ((err: unknown) => boolean),
      message?: string | Error,
    ): Promise<void>;
  }

  const assert: AssertStrict;
  export default assert;
}
