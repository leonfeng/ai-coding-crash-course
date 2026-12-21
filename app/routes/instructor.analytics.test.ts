import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

vi.mock("~/lib/session", () => ({
  getCurrentUserId: vi.fn(),
}));

let testDb: ReturnType<typeof createTestDb>;

import { getCurrentUserId } from "~/lib/session";
import { loader } from "./instructor.analytics";

function mockSession(userId: number | null) {
  vi.mocked(getCurrentUserId).mockResolvedValue(userId);
}

describe("instructor.analytics route loader", () => {
  beforeEach(() => {
    testDb = createTestDb();
    vi.resetAllMocks();
  });

  it("returns 401 when there is no session", async () => {
    mockSession(null);
    const request = new Request("http://localhost/instructor/analytics");
    await expect(loader({ request } as never)).rejects.toMatchObject({
      init: { status: 401 },
    });
  });

  it("returns 403 for a non-instructor/non-admin user", async () => {
    const student = testDb
      .insert(schema.users)
      .values({
        name: "Student",
        username: "student",
        email: "student@example.com",
        role: UserRole.Student,
      })
      .returning()
      .get();
    mockSession(student.id);
    const request = new Request("http://localhost/instructor/analytics");
    await expect(loader({ request } as never)).rejects.toMatchObject({
      init: { status: 403 },
    });
  });

  it("loads instructor-scoped analytics for an instructor", async () => {
    const instructor = testDb
      .insert(schema.users)
      .values({
        name: "Instructor",
        username: "instructor",
        email: "instructor@example.com",
        role: UserRole.Instructor,
      })
      .returning()
      .get();
    mockSession(instructor.id);
    const request = new Request("http://localhost/instructor/analytics");
    const data = await loader({ request } as never);
    expect(data.isAdmin).toBe(false);
    expect(data.analytics).toMatchObject({
      revenue: 0,
      enrollments: 0,
      completionRate: 0,
      courses: [],
    });
  });

  it("loads global analytics for an admin", async () => {
    const admin = testDb
      .insert(schema.users)
      .values({
        name: "Admin",
        username: "admin",
        email: "admin@example.com",
        role: UserRole.Admin,
      })
      .returning()
      .get();
    mockSession(admin.id);
    const request = new Request("http://localhost/instructor/analytics");
    const data = await loader({ request } as never);
    expect(data.isAdmin).toBe(true);
    expect(data.analytics).toMatchObject({
      revenue: 0,
      enrollments: 0,
      completionRate: 0,
      courses: [],
    });
  });
});
