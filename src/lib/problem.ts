import type { SupportedLanguage } from "@/types/assessment";

export interface CodingProblem {
  id: string;
  title: string;
  difficulty: "Medium";
  timeLimitMinutes: number;
  problemStatement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string[];
  sampleInput: string;
  sampleOutput: string;
  explanation: string;
  starterCode: Record<SupportedLanguage, string>;
}

export const ASSESSMENT_PROBLEM: CodingProblem = {
  id: "prob-rate-limiter-window",
  title: "Sliding Window API Request Throttler",
  difficulty: "Medium",
  timeLimitMinutes: 15,
  problemStatement: `You are designing a request rate-limiter for an internal API gateway. Given a chronological stream of incoming request logs (each containing a user ID and an integer timestamp in seconds), determine whether each request should be ALLOWED or REJECTED.

A user is permitted at most \`maxRequests\` allowed requests within any sliding window of \`windowSeconds\` seconds (inclusive of boundaries: \`[timestamp - windowSeconds + 1, timestamp]\`).

Note: Rejected requests do NOT count toward the user's allowed request quota in subsequent sliding window checks.`,
  inputFormat: `• requests: A list/array of tuples or objects representing (userId: string, timestamp: int), sorted in non-decreasing order of timestamp.
• maxRequests: An integer representing the maximum allowed requests per user within the window.
• windowSeconds: An integer representing the sliding window length in seconds.`,
  outputFormat: `Return a list/array of booleans of the same length as \`requests\`, where \`true\` indicates the request was ALLOWED and \`false\` indicates the request was REJECTED.`,
  constraints: [
    "1 <= requests.length <= 10^5",
    "1 <= maxRequests <= 1000",
    "1 <= windowSeconds <= 86400",
    "0 <= timestamp <= 10^9 (timestamps are non-decreasing)",
    "userId consists of 1 to 32 alphanumeric characters",
    "Target Time Complexity: O(N) amortized across all requests",
  ],
  sampleInput: `requests = [
  ("alice", 1),
  ("alice", 2),
  ("bob",   2),
  ("alice", 3),
  ("alice", 11),
  ("alice", 11)
]
maxRequests = 2
windowSeconds = 10`,
  sampleOutput: `[true, true, true, false, true, false]`,
  explanation: `1. ("alice", 1)  -> Window [-8, 1]: Alice has 0 prior allowed requests. Allowed (1/2) -> true.
2. ("alice", 2)  -> Window [-7, 2]: Alice has 1 allowed request at t=1. Allowed (2/2) -> true.
3. ("bob", 2)    -> Window [-7, 2]: Bob has 0 prior allowed requests. Allowed (1/2) -> true.
4. ("alice", 3)  -> Window [-6, 3]: Alice already has 2 allowed requests (t=1, t=2). Rejected -> false.
5. ("alice", 11) -> Window [2, 11]: Request at t=1 fell outside window; Alice has 1 active allowed request (t=2). Allowed (2/2) -> true.
6. ("alice", 11) -> Window [2, 11]: Alice now has 2 active allowed requests (t=2, t=11). Quota full -> false.`,
  starterCode: {
    python: `from collections import defaultdict, deque
from typing import List, Tuple

def evaluate_requests(
    requests: List[Tuple[str, int]],
    max_requests: int,
    window_seconds: int
) -> List[bool]:
    """
    Determine whether each incoming request is allowed within the sliding window.
    """
    # Write your implementation here
    results: List[bool] = []
    
    return results
`,
    javascript: `/**
 * Determine whether each incoming request is allowed within the sliding window.
 * @param {Array<[string, number]>} requests - Array of [userId, timestamp] pairs
 * @param {number} maxRequests - Max allowed requests per sliding window
 * @param {number} windowSeconds - Sliding window size in seconds
 * @returns {boolean[]}
 */
function evaluateRequests(requests, maxRequests, windowSeconds) {
  // Write your implementation here
  const results = [];

  return results;
}

module.exports = { evaluateRequests };
`,
    java: `import java.util.*;

public class RateLimiter {
    public static class Request {
        public final String userId;
        public final int timestamp;

        public Request(String userId, int timestamp) {
            this.userId = userId;
            this.timestamp = timestamp;
        }
    }

    public List<Boolean> evaluateRequests(
        List<Request> requests,
        int maxRequests,
        int windowSeconds
    ) {
        // Write your implementation here
        List<Boolean> results = new ArrayList<>();
        
        return results;
    }
}
`,
  },
};
