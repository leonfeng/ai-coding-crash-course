import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb } from "~/test/setup";
import * as schema from "~/db/schema";

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

let testDb: ReturnType<typeof createTestDb>;

import {
  getInstructorAnalytics,
  getGlobalAnalytics,
} from "./analyticsService";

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

function createCategory(overrides: Partial<typeof schema.categories.$inferInsert> = {}) {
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

      const courseA = createCourse(instructorA.id, category.id, { title: "Course A" });
      const courseB = createCourse(instructorB.id, category.id, { title: "Course B" });

      // Instructor A: one $50 purchase and one completed enrollment
      testDb.insert(schema.purchases).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseA.id,
        amountPaid: 5000,
      }).run();
      testDb.insert(schema.enrollments).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseA.id,
        completedAt: new Date().toISOString(),
      }).run();

      // Instructor B: one $100 purchase and one incomplete enrollment (should not count for A)
      testDb.insert(schema.purchases).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseB.id,
        amountPaid: 10000,
      }).run();
      testDb.insert(schema.enrollments).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseB.id,
      }).run();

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

      const courseA = createCourse(instructorA.id, category.id, { title: "Course A" });
      const courseB = createCourse(instructorB.id, category.id, { title: "Course B" });

      testDb.insert(schema.purchases).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseA.id,
        amountPaid: 5000,
      }).run();
      testDb.insert(schema.purchases).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseB.id,
        amountPaid: 10000,
      }).run();
      testDb.insert(schema.enrollments).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseA.id,
        completedAt: new Date().toISOString(),
      }).run();
      testDb.insert(schema.enrollments).values({
        userId: createUser({ role: schema.UserRole.Student }).id,
        courseId: courseB.id,
      }).run();

      const analytics = getGlobalAnalytics();

      expect(analytics.revenue).toBe(15000);
      expect(analytics.enrollments).toBe(2);
      expect(analytics.completionRate).toBe(50);
      expect(analytics.courses).toHaveLength(2);
    });

    it("returns zero metrics when there are no courses", () => {
      const analytics = getGlobalAnalytics();

      expect(analytics.revenue).toBe(0);
      expect(analytics.enrollments).toBe(0);
      expect(analytics.completionRate).toBe(0);
      expect(analytics.courses).toEqual([]);
    });
  });
});
