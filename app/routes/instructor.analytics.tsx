import { Link } from "react-router";
import type { Route } from "./+types/instructor.analytics";
import {
  getInstructorAnalytics,
  getGlobalAnalytics,
} from "~/services/analyticsService";
import { getCurrentUserId } from "~/lib/session";
import { getUserById } from "~/services/userService";
import { UserRole } from "~/db/schema";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { data, isRouteErrorResponse } from "react-router";
import { DollarSign, Users, GraduationCap } from "lucide-react";

export function meta() {
  return [{ title: "Analytics — Cadence" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const currentUserId = await getCurrentUserId(request);

  if (!currentUserId) {
    throw data("Select a user from the DevUI panel to view analytics.", {
      status: 401,
    });
  }

  const currentUser = getUserById(currentUserId);

  if (
    !currentUser ||
    (currentUser.role !== UserRole.Instructor &&
      currentUser.role !== UserRole.Admin)
  ) {
    throw data("Only instructors and admins can access analytics.", {
      status: 403,
    });
  }

  const isAdmin = currentUser.role === UserRole.Admin;
  const analytics = isAdmin
    ? getGlobalAnalytics()
    : getInstructorAnalytics(currentUserId);

  return { analytics, isAdmin };
}

function formatMoney(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <div className="h-9 w-40 bg-muted rounded" />
          <div className="mt-2 h-5 w-72 bg-muted rounded" />
        </div>
        <div className="h-10 w-32 bg-muted rounded" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="h-4 w-24 bg-muted rounded" />
              <div className="mt-2 h-8 w-full bg-muted rounded" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  icon,
}: {
  title: string;
  value: string | number;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent className="pt-0">
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const { analytics, isAdmin } = loaderData;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <Link to="/instructor" className="hover:text-foreground">
          My Courses
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Analytics</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">
          {isAdmin ? "Global Analytics" : "Instructor Analytics"}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {isAdmin
            ? "Aggregate revenue, enrollments, and completion across all courses and instructors."
            : "Your courses' revenue, enrollments, and completion at a glance."}
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-3 mb-8">
        <StatCard
          title="Total Revenue"
          value={formatMoney(analytics.revenue)}
          icon={<DollarSign className="mr-2 size-4" />}
        />
        <StatCard
          title="Total Enrollments"
          value={analytics.enrollments}
          icon={<Users className="mr-2 size-4" />}
        />
        <StatCard
          title="Completion Rate"
          value={`${analytics.completionRate}%`}
          icon={<GraduationCap className="mr-2 size-4" />}
        />
      </div>

      {/* Per-course table */}
      <Card>
        <CardHeader>
          <CardTitle>Per Course</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-left">
                  <th className="px-4 py-3 font-medium">Course</th>
                  <th className="px-4 py-3 font-medium text-right">Revenue</th>
                  <th className="px-4 py-3 font-medium text-right">
                    Enrollments
                  </th>
                  <th className="px-4 py-3 font-medium text-right">
                    Completion
                  </th>
                </tr>
              </thead>
              <tbody>
                {analytics.courses.length === 0 ? (
                  <tr>
                    <td
                      className="px-4 py-6 text-center text-muted-foreground"
                      colSpan={4}
                    >
                      No courses yet.
                    </td>
                  </tr>
                ) : (
                  analytics.courses.map((course) => (
                    <tr key={course.id} className="border-b border-border">
                      <td className="px-4 py-3">
                        <Link
                          to={`/courses/${course.slug}`}
                          className="font-medium hover:text-primary"
                        >
                          {course.title}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatMoney(course.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {course.enrollments}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {course.completionRate}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading analytics.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else if (error.status === 403) {
      title = "Access denied";
      message =
        typeof error.data === "string"
          ? error.data
          : "Only instructors and admins can access this page.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <div className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Link to="/courses">
            <Button variant="outline">Browse Courses</Button>
          </Link>
          <Link to="/">
            <Button>Go Home</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
