import { describe, expect, it, vi } from "vitest";
import { handleApiError } from "@/lib/api/http";
import { isServiceError, ServiceError } from "@/services/assessmentService";

describe("API error mapping", () => {
  it("maps a local ServiceError to its status code", async () => {
    const res = handleApiError(
      new ServiceError(409, "ALREADY_ATTEMPTED", "An attempt already exists")
    );

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "ALREADY_ATTEMPTED", message: "An attempt already exists" },
    });
  });

  it("recognises a ServiceError thrown by a separately bundled module copy", () => {
    class ForeignServiceError extends Error {
      constructor(
        public readonly statusCode: number,
        public readonly code: string,
        message: string
      ) {
        super(message);
        this.name = "ServiceError";
      }
    }

    const err = new ForeignServiceError(409, "ALREADY_ATTEMPTED", "An attempt already exists");

    // A different class identity is exactly what happens across Next route bundles.
    expect(err instanceof ServiceError).toBe(false);
    expect(isServiceError(err)).toBe(true);

    const res = handleApiError(err);
    expect(res.status).toBe(409);
  });

  it("shares the ServiceError constructor across module reloads", async () => {
    vi.resetModules();
    const first = await import("@/services/assessmentService");
    vi.resetModules();
    const second = await import("@/services/assessmentService");

    expect(first.ServiceError).toBe(second.ServiceError);
  });

  it("still hides unexpected errors behind a 500 response", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = handleApiError(new Error("database password leaked"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected server error occurred",
      },
    });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
