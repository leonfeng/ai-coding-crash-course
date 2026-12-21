import { eq, and, or, sql, isNotNull } from "drizzle-orm";
import { db } from "~/db";
import { purchases, enrollments, courses } from "~/db/schema";

// ─── Analytics Service ───
// Aggregates revenue, enrollments, and completion for an instructor's own
// courses (scoped analytics) or across all courses (global admin analytics).
// Uses positional parameters (project convention).

export interface CourseAnalytics {
  id: number;
  title: string;
  slug: string;
  revenue: number;
  enrollments: number;
  completionRate: number;
}

export interface Analytics {
  revenue: number;
  enrollments: number;
  completionRate: number;
  courses: CourseAnalytics[];
}

function analyticsForCourseIds(courseIds: number[]): Analytics {
  if (courseIds.length === 0) {
    return { revenue: 0, enrollments: 0, completionRate: 0, courses: [] };
  }

  const purchaseFilter = or(
    ...courseIds.map((id) => eq(purchases.courseId, id))
  );
  const enrollmentFilter = or(
    ...courseIds.map((id) => eq(enrollments.courseId, id))
  );

  // ─── Totals ───
  const revenueRow = db
    .select({ revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)` })
    .from(purchases)
    .where(purchaseFilter)
    .get();
  const revenue = Number(revenueRow?.revenue ?? 0);

  const enrollmentRow = db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(enrollmentFilter)
    .get();
  const enrollmentCount = Number(enrollmentRow?.count ?? 0);

  const completedRow = db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(and(enrollmentFilter, isNotNull(enrollments.completedAt)))
    .get();
  const completedEnrollments = Number(completedRow?.count ?? 0);
  const completionRate =
    enrollmentCount === 0
      ? 0
      : Math.round((completedEnrollments / enrollmentCount) * 100);

  // ─── Per-course breakdown ───
  const revenueByCourseRows = db
    .select({
      courseId: purchases.courseId,
      revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
    })
    .from(purchases)
    .where(purchaseFilter)
    .groupBy(purchases.courseId)
    .all();
  const revenueByCourse = new Map(
    revenueByCourseRows.map((row) => [row.courseId, Number(row.revenue ?? 0)])
  );

  const enrollmentByCourseRows = db
    .select({
      courseId: enrollments.courseId,
      count: sql<number>`count(*)`,
    })
    .from(enrollments)
    .where(enrollmentFilter)
    .groupBy(enrollments.courseId)
    .all();
  const enrollmentByCourse = new Map(
    enrollmentByCourseRows.map((row) => [row.courseId, Number(row.count ?? 0)])
  );

  const completedByCourseRows = db
    .select({
      courseId: enrollments.courseId,
      count: sql<number>`count(*)`,
    })
    .from(enrollments)
    .where(and(enrollmentFilter, isNotNull(enrollments.completedAt)))
    .groupBy(enrollments.courseId)
    .all();
  const completedByCourse = new Map(
    completedByCourseRows.map((row) => [row.courseId, Number(row.count ?? 0)])
  );

  const courseRows = db
    .select({ id: courses.id, title: courses.title, slug: courses.slug })
    .from(courses)
    .where(or(...courseIds.map((id) => eq(courses.id, id))))
    .all();

  const coursesWithStats: CourseAnalytics[] = courseRows.map((course) => {
    const courseEnrollments = enrollmentByCourse.get(course.id) ?? 0;
    const courseCompleted = completedByCourse.get(course.id) ?? 0;
    return {
      id: course.id,
      title: course.title,
      slug: course.slug,
      revenue: revenueByCourse.get(course.id) ?? 0,
      enrollments: courseEnrollments,
      completionRate:
        courseEnrollments === 0
          ? 0
          : Math.round((courseCompleted / courseEnrollments) * 100),
    };
  });

  return {
    revenue,
    enrollments: enrollmentCount,
    completionRate,
    courses: coursesWithStats,
  };
}

export function getInstructorAnalytics(instructorId: number): Analytics {
  const courseIds = db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.instructorId, instructorId))
    .all()
    .map((course) => course.id);
  return analyticsForCourseIds(courseIds);
}

export function getGlobalAnalytics(): Analytics {
  const courseIds = db
    .select({ id: courses.id })
    .from(courses)
    .all()
    .map((course) => course.id);
  return analyticsForCourseIds(courseIds);
}
