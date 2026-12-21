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

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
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

  it("loads range-filtered analytics when timeRange is provided", async () => {
    const instructor = testDb
      .insert(schema.users)
      .values({
        name: "Instructor",
        username: "instructor.range",
        email: "instructor.range@example.com",
        role: UserRole.Instructor,
      })
      .returning()
      .get();
    mockSession(instructor.id);

    const category = testDb
      .insert(schema.categories)
      .values({ name: "Programming", slug: "programming.range" })
      .returning()
      .get();
    const course = testDb
      .insert(schema.courses)
      .values({
        title: "Test Course",
        slug: `test-course-range-${Math.random().toString(36).slice(2)}`,
        description: "A test course",
        instructorId: instructor.id,
        categoryId: category.id,
        status: schema.CourseStatus.Published,
      })
      .returning()
      .get();

    const student = testDb
      .insert(schema.users)
      .values({
        name: "Student",
        username: "student.range",
        email: "student.range@example.com",
        role: UserRole.Student,
      })
      .returning()
      .get();
    const student2 = testDb
      .insert(schema.users)
      .values({
        name: "Student 2",
        username: "student2.range",
        email: "student2.range@example.com",
        role: UserRole.Student,
      })
      .returning()
      .get();

    // Enrolled within the last 7 days and completed
    testDb
      .insert(schema.enrollments)
      .values({
        userId: student.id,
        courseId: course.id,
        enrolledAt: daysAgo(5),
        completedAt: daysAgo(2),
      })
      .run();
    // Enrolled 50 days ago (outside the 7-day window) and completed
    testDb
      .insert(schema.enrollments)
      .values({
        userId: student2.id,
        courseId: course.id,
        enrolledAt: daysAgo(50),
        completedAt: daysAgo(40),
      })
      .run();

    const request = new Request(
      "http://localhost/instructor/analytics?timeRange=7d"
    );
    const data = await loader({ request } as never);

    expect(data.analytics.enrollments).toBe(1);
    expect(data.analytics.completionRate).toBe(100);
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
