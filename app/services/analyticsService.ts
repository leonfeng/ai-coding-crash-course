import { eq, and, or, sql, isNotNull, gte } from "drizzle-orm";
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

export type TimeRange = "all-time" | "7d" | "30d" | "90d";

// Number of days to look back for each time range. `all-time` means no date filter.
const RANGE_DAYS: Record<TimeRange, number | undefined> = {
  "all-time": undefined,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

function analyticsForCourseIds(
  courseIds: number[],
  timeRange: TimeRange = "all-time"
): Analytics {
  if (courseIds.length === 0) {
    return { revenue: 0, enrollments: 0, completionRate: 0, courses: [] };
  }

  const purchaseFilter = or(
    ...courseIds.map((id) => eq(purchases.courseId, id))
  );
  const enrollmentFilter = or(
    ...courseIds.map((id) => eq(enrollments.courseId, id))
  );

  const days = RANGE_DAYS[timeRange];
  const startDate =
    days === undefined
      ? undefined
      : new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  // Enrollments and completions are scoped to the selected time range,
  // filtered by enrollment date (defaults to all-time).
  const enrollmentWhere =
    startDate === undefined
      ? enrollmentFilter
      : and(enrollmentFilter, gte(enrollments.enrolledAt, startDate));

  // Purchases (revenue) are scoped to the same selected time window,
  // filtered by purchase date.
  const purchaseWhere =
    startDate === undefined
      ? purchaseFilter
      : and(purchaseFilter, gte(purchases.createdAt, startDate));


  // ─── Totals ───
  const revenueRow = db
    .select({ revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)` })
    .from(purchases)
    .where(purchaseWhere)
    .get();
  const revenue = Number(revenueRow?.revenue ?? 0);

  const enrollmentRow = db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(enrollmentWhere)
    .get();
  const enrollmentCount = Number(enrollmentRow?.count ?? 0);

  const completedRow = db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(and(enrollmentWhere, isNotNull(enrollments.completedAt)))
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
    .where(purchaseWhere)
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
    .where(enrollmentWhere)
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
    .where(and(enrollmentWhere, isNotNull(enrollments.completedAt)))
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

export function getInstructorAnalytics(
  instructorId: number,
  timeRange: TimeRange = "all-time"
): Analytics {
  const courseIds = db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.instructorId, instructorId))
    .all()
    .map((course) => course.id);
  return analyticsForCourseIds(courseIds, timeRange);
}

export function getGlobalAnalytics(
  timeRange: TimeRange = "all-time"
): Analytics {
  const courseIds = db
    .select({ id: courses.id })
    .from(courses)
    .all()
    .map((course) => course.id);
  return analyticsForCourseIds(courseIds, timeRange);
}
