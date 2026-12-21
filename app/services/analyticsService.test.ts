import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb } from "~/test/setup";
import * as schema from "~/db/schema";

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

let testDb: ReturnType<typeof createTestDb>;

import { getInstructorAnalytics, getGlobalAnalytics } from "./analyticsService";

let userCounter = 0;

function createUser(overrides: Partial<typeof schema.users.$inferInsert> = {}) {
  return testDb
    .insert(schema.users)
    .values({
      name: "Test User",
      username: `test.user.${++userCounter}`,
      email: `test.user.${userCounter}@example.com`,
      role: schema.UserRole.Student,
      ...overrides,
    })
    .returning()
    .get();
}

let categoryCounter = 0;

function createCategory(
  overrides: Partial<typeof schema.categories.$inferInsert> = {}
) {
  return testDb
    .insert(schema.categories)
    .values({
      name: "Programming",
      slug: `programming.${++categoryCounter}`,
      ...overrides,
    })
    .returning()
    .get();
}

function createCourse(
  instructorId: number,
  categoryId: number,
  overrides: Partial<typeof schema.courses.$inferInsert> = {}
) {
  return testDb
    .insert(schema.courses)
    .values({
      title: "Test Course",
      slug: `test-course-${Math.random().toString(36).slice(2)}`,
      description: "A test course",
      instructorId,
      categoryId,
      status: schema.CourseStatus.Published,
      ...overrides,
    })
    .returning()
    .get();
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

describe("analyticsService", () => {
  beforeEach(() => {
    testDb = createTestDb();
  });

  describe("getInstructorAnalytics", () => {
    it("returns zero metrics and an empty table for an instructor with no courses", () => {
      const instructor = createUser({
        name: "No Courses Instructor",
        username: "no.courses.instructor",
        email: "no.courses.instructor@example.com",
        role: schema.UserRole.Instructor,
      });

      const analytics = getInstructorAnalytics(instructor.id);

      expect(analytics.revenue).toBe(0);
      expect(analytics.enrollments).toBe(0);
      expect(analytics.completionRate).toBe(0);
      expect(analytics.courses).toEqual([]);
    });

    it("scopes revenue, enrollments, and completion to the instructor's own courses", () => {
      const category = createCategory();
      const instructorA = createUser({
        name: "Instructor A",
        username: "instructor.a",
        email: "instructor.a@example.com",
        role: schema.UserRole.Instructor,
      });
      const instructorB = createUser({
        name: "Instructor B",
        username: "instructor.b",
        email: "instructor.b@example.com",
        role: schema.UserRole.Instructor,
      });

      const courseA = createCourse(instructorA.id, category.id, {
        title: "Course A",
      });
      const courseB = createCourse(instructorB.id, category.id, {
        title: "Course B",
      });

      // Instructor A: one $50 purchase and one completed enrollment
      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseA.id,
          amountPaid: 5000,
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseA.id,
          completedAt: new Date().toISOString(),
        })
        .run();

      // Instructor B: one $100 purchase and one incomplete enrollment (should not count for A)
      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseB.id,
          amountPaid: 10000,
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseB.id,
        })
        .run();

      const analytics = getInstructorAnalytics(instructorA.id);

      expect(analytics.revenue).toBe(5000);
      expect(analytics.enrollments).toBe(1);
      expect(analytics.completionRate).toBe(100);
      expect(analytics.courses).toHaveLength(1);
      expect(analytics.courses[0].id).toBe(courseA.id);
      expect(analytics.courses[0].title).toBe("Course A");
      expect(analytics.courses[0].revenue).toBe(5000);
      expect(analytics.courses[0].enrollments).toBe(1);
      expect(analytics.courses[0].completionRate).toBe(100);
    });

    it("filters enrollments and completion by enrollment date within the selected range", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.range",
        email: "instructor.range@example.com",
        role: schema.UserRole.Instructor,
      });
      const course = createCourse(instructor.id, category.id, {
        title: "Course",
      });

      const student = createUser({ role: schema.UserRole.Student });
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
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          enrolledAt: daysAgo(50),
          completedAt: daysAgo(40),
        })
        .run();

      const withinRange = getInstructorAnalytics(instructor.id, "7d");
      expect(withinRange.enrollments).toBe(1);
      expect(withinRange.completionRate).toBe(100);

      const allTime = getInstructorAnalytics(instructor.id, "all-time");
      expect(allTime.enrollments).toBe(2);
      expect(allTime.completionRate).toBe(100);
    });

    it("filters revenue by purchase date within the selected range", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.revenue.range",
        email: "instructor.revenue.range@example.com",
        role: schema.UserRole.Instructor,
      });
      const course = createCourse(instructor.id, category.id, {
        title: "Course",
      });

      const student = createUser({ role: schema.UserRole.Student });

      // Purchased within the last 7 days
      testDb
        .insert(schema.purchases)
        .values({
          userId: student.id,
          courseId: course.id,
          amountPaid: 5000,
          createdAt: daysAgo(5),
        })
        .run();
      // Purchased 50 days ago (outside the 7-day window)
      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          amountPaid: 10000,
          createdAt: daysAgo(50),
        })
        .run();

      const withinRange = getInstructorAnalytics(instructor.id, "7d");
      expect(withinRange.revenue).toBe(5000);

      const allTime = getInstructorAnalytics(instructor.id, "all-time");
      expect(allTime.revenue).toBe(15000);
    });

    it("scopes range-filtered metrics to the instructor's own courses", () => {
      const category = createCategory();
      const instructorA = createUser({
        name: "Instructor A",
        username: "instructor.a.range",
        email: "instructor.a.range@example.com",
        role: schema.UserRole.Instructor,
      });
      const instructorB = createUser({
        name: "Instructor B",
        username: "instructor.b.range",
        email: "instructor.b.range@example.com",
        role: schema.UserRole.Instructor,
      });
      const courseA = createCourse(instructorA.id, category.id, {
        title: "Course A",
      });
      const courseB = createCourse(instructorB.id, category.id, {
        title: "Course B",
      });

      const student = createUser({ role: schema.UserRole.Student });
      // Instructor A: enrolled within the last 7 days, completed
      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: courseA.id,
          enrolledAt: daysAgo(3),
          completedAt: daysAgo(1),
        })
        .run();
      // Instructor B: enrolled within the last 7 days, not completed (should not count for A)
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseB.id,
          enrolledAt: daysAgo(3),
        })
        .run();

      const analytics = getInstructorAnalytics(instructorA.id, "7d");
      expect(analytics.enrollments).toBe(1);
      expect(analytics.completionRate).toBe(100);
      expect(analytics.courses).toHaveLength(1);
      expect(analytics.courses[0].id).toBe(courseA.id);
    });

    it("returns a zero completion rate when enrollments are not completed", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.zero",
        email: "instructor.zero@example.com",
        role: schema.UserRole.Instructor,
      });
      const course = createCourse(instructor.id, category.id, {
        title: "Course",
      });

      const student = createUser({ role: schema.UserRole.Student });
      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: course.id,
          enrolledAt: daysAgo(5),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          enrolledAt: daysAgo(5),
        })
        .run();

      const analytics = getInstructorAnalytics(instructor.id, "all-time");
      expect(analytics.enrollments).toBe(2);
      expect(analytics.completionRate).toBe(0);
    });
  });

    it("computes per-course rows with title, revenue, enrollment count, and completion rate", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.percourse",
        email: "instructor.percourse@example.com",
        role: schema.UserRole.Instructor,
      });

      const courseA = createCourse(instructor.id, category.id, {
        title: "Course A",
      });
      const courseB = createCourse(instructor.id, category.id, {
        title: "Course B",
      });

      const student = createUser({ role: schema.UserRole.Student });

      testDb
        .insert(schema.purchases)
        .values({ userId: student.id, courseId: courseA.id, amountPaid: 5000 })
        .run();
      testDb
        .insert(schema.purchases)
        .values({ userId: student.id, courseId: courseB.id, amountPaid: 2000 })
        .run();

      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: courseA.id,
          enrolledAt: daysAgo(5),
          completedAt: daysAgo(2),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: courseB.id,
          enrolledAt: daysAgo(5),
        })
        .run();

      const analytics = getInstructorAnalytics(instructor.id, "all-time");

      expect(analytics.courses).toHaveLength(2);

      const byTitle = Object.fromEntries(
        analytics.courses.map((c) => [c.title, c])
      );
      expect(byTitle["Course A"].revenue).toBe(5000);
      expect(byTitle["Course A"].enrollments).toBe(1);
      expect(byTitle["Course A"].completionRate).toBe(100);
      expect(byTitle["Course B"].revenue).toBe(2000);
      expect(byTitle["Course B"].enrollments).toBe(1);
      expect(byTitle["Course B"].completionRate).toBe(0);
    });

    it("filters per-course revenue by purchase date and enrollments by enrollment date", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.percourse.range",
        email: "instructor.percourse.range@example.com",
        role: schema.UserRole.Instructor,
      });

      const course = createCourse(instructor.id, category.id, {
        title: "Course",
      });

      const student = createUser({ role: schema.UserRole.Student });

      // In range
      testDb
        .insert(schema.purchases)
        .values({
          userId: student.id,
          courseId: course.id,
          amountPaid: 5000,
          createdAt: daysAgo(5),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: course.id,
          enrolledAt: daysAgo(5),
          completedAt: daysAgo(2),
        })
        .run();

      // Out of range
      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          amountPaid: 10000,
          createdAt: daysAgo(50),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          enrolledAt: daysAgo(50),
        })
        .run();

      const withinRange = getInstructorAnalytics(instructor.id, "7d");
      expect(withinRange.courses).toHaveLength(1);
      expect(withinRange.courses[0].revenue).toBe(5000);
      expect(withinRange.courses[0].enrollments).toBe(1);
      expect(withinRange.courses[0].completionRate).toBe(100);

      const allTime = getInstructorAnalytics(instructor.id, "all-time");
      expect(allTime.courses).toHaveLength(1);
      expect(allTime.courses[0].revenue).toBe(15000);
      expect(allTime.courses[0].enrollments).toBe(2);
      expect(allTime.courses[0].completionRate).toBe(50);
    });

  describe("getGlobalAnalytics", () => {
    it("aggregates revenue, enrollments, and completion across all courses and instructors", () => {
      const category = createCategory();
      const instructorA = createUser({
        name: "Instructor A",
        username: "instructor.a",
        email: "instructor.a@example.com",
        role: schema.UserRole.Instructor,
      });
      const instructorB = createUser({
        name: "Instructor B",
        username: "instructor.b",
        email: "instructor.b@example.com",
        role: schema.UserRole.Instructor,
      });

      const courseA = createCourse(instructorA.id, category.id, {
        title: "Course A",
      });
      const courseB = createCourse(instructorB.id, category.id, {
        title: "Course B",
      });

      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseA.id,
          amountPaid: 5000,
        })
        .run();
      testDb
        .insert(schema.purchases)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseB.id,
          amountPaid: 10000,
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseA.id,
          completedAt: new Date().toISOString(),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: courseB.id,
        })
        .run();

      const analytics = getGlobalAnalytics();

      expect(analytics.revenue).toBe(15000);
      expect(analytics.enrollments).toBe(2);
      expect(analytics.completionRate).toBe(50);
      expect(analytics.courses).toHaveLength(2);
    });

    it("filters enrollments and completion by enrollment date within the selected range", () => {
      const category = createCategory();
      const instructor = createUser({
        name: "Instructor",
        username: "instructor.global.range",
        email: "instructor.global.range@example.com",
        role: schema.UserRole.Instructor,
      });
      const course = createCourse(instructor.id, category.id, {
        title: "Course",
      });

      const student = createUser({ role: schema.UserRole.Student });
      testDb
        .insert(schema.enrollments)
        .values({
          userId: student.id,
          courseId: course.id,
          enrolledAt: daysAgo(5),
          completedAt: daysAgo(2),
        })
        .run();
      testDb
        .insert(schema.enrollments)
        .values({
          userId: createUser({ role: schema.UserRole.Student }).id,
          courseId: course.id,
          enrolledAt: daysAgo(50),
        })
        .run();

      const withinRange = getGlobalAnalytics("7d");
      expect(withinRange.enrollments).toBe(1);
      expect(withinRange.completionRate).toBe(100);

      const allTime = getGlobalAnalytics("all-time");
      expect(allTime.enrollments).toBe(2);
      expect(allTime.completionRate).toBe(50);
    });

    it("returns zero metrics when there are no courses", () => {
      const analytics = getGlobalAnalytics();

      expect(analytics.revenue).toBe(0);
      expect(analytics.enrollments).toBe(0);
      expect(analytics.completionRate).toBe(0);
      expect(analytics.courses).toEqual([]);
    });

    it("includes every course across instructors in the per-course rows", () => {
      const category = createCategory();
      const instructorA = createUser({
        name: "Instructor A",
        username: "instructor.a.global",
        email: "instructor.a.global@example.com",
        role: schema.UserRole.Instructor,
      });
      const instructorB = createUser({
        name: "Instructor B",
        username: "instructor.b.global",
        email: "instructor.b.global@example.com",
        role: schema.UserRole.Instructor,
      });

      const courseA = createCourse(instructorA.id, category.id, {
        title: "Course A",
      });
      const courseB = createCourse(instructorB.id, category.id, {
        title: "Course B",
      });

      const student = createUser({ role: schema.UserRole.Student });
      testDb
        .insert(schema.purchases)
        .values({ userId: student.id, courseId: courseA.id, amountPaid: 5000 })
        .run();
      testDb
        .insert(schema.purchases)
        .values({ userId: student.id, courseId: courseB.id, amountPaid: 3000 })
        .run();

      const analytics = getGlobalAnalytics();
      expect(analytics.courses).toHaveLength(2);

      const byTitle = Object.fromEntries(
        analytics.courses.map((c) => [c.title, c])
      );
      expect(byTitle["Course A"].revenue).toBe(5000);
      expect(byTitle["Course B"].revenue).toBe(3000);
    });

  });
});
