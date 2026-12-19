import { and, eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { courseReviews, courses } from "~/db/schema";
import { isUserEnrolled } from "~/services/enrollmentService";

// ─── Course Review Service ───
// Handles star ratings for courses (1–5), enrollment-based gating, and rating
// aggregation. One review per user per course; submitting again updates it.

export function getCourseReview(courseId: number, userId: number) {
  return db
    .select()
    .from(courseReviews)
    .where(
      and(
        eq(courseReviews.courseId, courseId),
        eq(courseReviews.userId, userId)
      )
    )
    .get();
}

export function getCourseRatingStats(courseId: number) {
  const result = db
    .select({
      avg: sql`avg(${courseReviews.rating})`,
      count: sql<number>`count(*)`,
    })
    .from(courseReviews)
    .where(eq(courseReviews.courseId, courseId))
    .get();

  return {
    average:
      result?.avg == null ? null : Math.round(Number(result.avg) * 10) / 10,
    count: result?.count ?? 0,
  };
}

export function getCourseRatings() {
  return db
    .select({
      courseId: courseReviews.courseId,
      avg: sql`avg(${courseReviews.rating})`,
      count: sql<number>`count(*)`,
    })
    .from(courseReviews)
    .groupBy(courseReviews.courseId)
    .all();
}

export function createOrUpdateCourseReview(
  userId: number,
  courseId: number,
  rating: number
) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("Rating must be an integer between 1 and 5");
  }

  // Only enrolled students can review a course.
  if (!isUserEnrolled(userId, courseId)) {
    throw new Error("You must be enrolled in this course to leave a rating.");
  }

  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, courseId))
    .get();
  if (!course) throw new Error("Course not found.");

  // Instructors cannot review their own courses.
  if (course.instructorId === userId) {
    throw new Error("Instructors cannot review their own courses.");
  }

  const now = new Date().toISOString();
  const existing = getCourseReview(courseId, userId);

  if (existing) {
    return db
      .update(courseReviews)
      .set({ rating, updatedAt: now })
      .where(eq(courseReviews.id, existing.id))
      .returning()
      .get();
  }

  return db
    .insert(courseReviews)
    .values({ userId, courseId, rating, createdAt: now, updatedAt: now })
    .returning()
    .get();
}
