import { describe, expect, it } from "vitest";
import { executeCodingTestCases } from "@/lib/sandbox/runner";
import type { CodingTestCase } from "@/types/exam";

const SAMPLE_CASES: CodingTestCase[] = [
  { id: "tc-vis", input: "5\n1 2 3 4 5\n", expectedOutput: "6", visible: true, marks: 2 },
  { id: "tc-hid", input: "4\n10 15 20 25\n", expectedOutput: "30", visible: false, marks: 3 },
];

describe("Coding Sandbox Runner", () => {
  it("executes Python 3 and JavaScript solutions and redacts hidden outputs when requested", async () => {
    const pyCode = `import sys
nums = list(map(int, sys.stdin.read().split()))
n = nums[0]
print(sum(x for x in nums[1:n+1] if x % 2 == 0))
`;
    const pyRes = await executeCodingTestCases({
      language: "python",
      code: pyCode,
      testCases: SAMPLE_CASES,
      includeHiddenOutput: false,
    });

    expect(pyRes.supported).toBe(true);
    expect(pyRes.passedCount).toBe(2);
    expect(pyRes.awardedMarks).toBe(5);
    expect(pyRes.results[0].expectedOutput).toBe("6");
    expect(pyRes.results[1].expectedOutput).toBeUndefined();
    expect(pyRes.results[1].actualOutput).toBe("(hidden passed)");

    const jsWrongCode = `const fs = require('fs');
const parts = fs.readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
console.log(parts[0] === 5 ? 6 : 999);
`;
    const jsRes = await executeCodingTestCases({
      language: "javascript",
      code: jsWrongCode,
      testCases: SAMPLE_CASES,
      includeHiddenOutput: false,
    });

    expect(jsRes.supported).toBe(true);
    expect(jsRes.passedCount).toBe(1);
    expect(jsRes.awardedMarks).toBe(2);
    expect(jsRes.results[0].passed).toBe(true);
    expect(jsRes.results[1].passed).toBe(false);
    expect(jsRes.results[1].actualOutput).toBe("(hidden failed)");
  });

  it("enforces wall-clock timeout on infinite loops and reports unsupported languages cleanly", async () => {
    const loopRes = await executeCodingTestCases({
      language: "python",
      code: "while True:\n    pass\n",
      testCases: [SAMPLE_CASES[0]],
      timeLimitMs: 300,
    });

    expect(loopRes.supported).toBe(true);
    expect(loopRes.passedCount).toBe(0);
    expect(loopRes.results[0].timedOut).toBe(true);
    expect(loopRes.results[0].stderr).toContain("Time limit exceeded");

    const javaRes = await executeCodingTestCases({
      language: "java",
      code: "class Main {}",
      testCases: [SAMPLE_CASES[0]],
    });
    expect(javaRes.supported).toBe(false);
    expect(javaRes.reason).toContain("not available");
  });
});
