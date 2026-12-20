import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import {
  createOrUpdateCourseReview,
  getCourseReview,
  getCourseRatingStats,
  getCourseRatings,
} from "./courseReviewService";

function enroll(userId: number, courseId: number) {
  testDb.insert(schema.enrollments).values({ userId, courseId }).run();
}

describe("courseReviewService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("createOrUpdateCourseReview", () => {
    it("creates a review for an enrolled student", () => {
      enroll(base.user.id, base.course.id);

      const review = createOrUpdateCourseReview(
        base.user.id,
        base.course.id,
        5
      );

      expect(review).toBeDefined();
      expect(review.rating).toBe(5);
      expect(review.userId).toBe(base.user.id);
      expect(review.courseId).toBe(base.course.id);
      expect(review.id).toBeDefined();
    });

    it("updates an existing review instead of creating a duplicate", () => {
      enroll(base.user.id, base.course.id);

      createOrUpdateCourseReview(base.user.id, base.course.id, 3);
      const updated = createOrUpdateCourseReview(
        base.user.id,
        base.course.id,
        5
      );

      expect(updated.rating).toBe(5);
      expect(getCourseRatings()).toHaveLength(1);
    });

    it("rejects a rating below 1", () => {
      enroll(base.user.id, base.course.id);

      expect(() =>
        createOrUpdateCourseReview(base.user.id, base.course.id, 0)
      ).toThrow("Rating must be an integer between 1 and 5");
    });

    it("rejects a rating above 5", () => {
      enroll(base.user.id, base.course.id);

      expect(() =>
        createOrUpdateCourseReview(base.user.id, base.course.id, 6)
      ).toThrow("Rating must be an integer between 1 and 5");
    });

    it("rejects a non-enrolled user", () => {
      expect(() =>
        createOrUpdateCourseReview(base.user.id, base.course.id, 5)
      ).toThrow("You must be enrolled in this course to leave a rating.");
    });

    it("rejects an instructor reviewing their own course", () => {
      enroll(base.instructor.id, base.course.id);

      expect(() =>
        createOrUpdateCourseReview(base.instructor.id, base.course.id, 5)
      ).toThrow("Instructors cannot review their own courses.");
    });
  });

  describe("getCourseReview", () => {
    it("returns the user's review for a course", () => {
      enroll(base.user.id, base.course.id);
      createOrUpdateCourseReview(base.user.id, base.course.id, 4);

      const review = getCourseReview(base.course.id, base.user.id);

      expect(review).toBeDefined();
      expect(review!.rating).toBe(4);
    });
    it("returns undefined when no review exists", () => {
      expect(getCourseReview(base.course.id, base.user.id)).toBeUndefined();
    });
  });

  describe("getCourseRatingStats", () => {
    it("returns null average and zero count when there are no reviews", () => {
      expect(getCourseRatingStats(base.course.id)).toEqual({
        average: null,
        count: 0,
      });
    });

    it("returns the average and count for a course with reviews", () => {
      enroll(base.user.id, base.course.id);
      createOrUpdateCourseReview(base.user.id, base.course.id, 4);

      const other = testDb
        .insert(schema.users)
        .values({
          name: "Other Student",
          username: "other.student",
          email: "other@example.com",
          role: schema.UserRole.Student,
        })
        .returning()
        .get();
      enroll(other.id, base.course.id);
      createOrUpdateCourseReview(other.id, base.course.id, 5);

      const stats = getCourseRatingStats(base.course.id);

      expect(stats.count).toBe(2);
      expect(stats.average).toBe(4.5);
    });
  });

  describe("getCourseRatings", () => {
    it("returns rating stats for every reviewed course", () => {
      enroll(base.user.id, base.course.id);
      createOrUpdateCourseReview(base.user.id, base.course.id, 5);

      const stats = getCourseRatings();

      expect(stats).toHaveLength(1);
      expect(stats[0].courseId).toBe(base.course.id);
      expect(Number(stats[0].avg)).toBe(5);
      expect(Number(stats[0].count)).toBe(1);
    });
  });
});
