import { eq, asc } from "drizzle-orm";
import { db } from "~/db";
import {
  lessonComments,
  lessons,
  modules,
  courses,
  users,
  UserRole,
} from "~/db/schema";

// ─── Lesson Comment Service ───
// Handles comments on individual lessons.
// Uses positional parameters (project convention).

export type LessonCommentWithUser = {
  id: number;
  lessonId: number;
  userId: number;
  body: string;
  parentId: number | null;
  createdAt: string;
  updatedAt: string;
  userName: string;
  userAvatarUrl: string | null;
};

export function getCommentsByLesson(lessonId: number): LessonCommentWithUser[] {
  return db
    .select({
      id: lessonComments.id,
      lessonId: lessonComments.lessonId,
      userId: lessonComments.userId,
      body: lessonComments.body,
      parentId: lessonComments.parentId,
      createdAt: lessonComments.createdAt,
      updatedAt: lessonComments.updatedAt,
      userName: users.name,
      userAvatarUrl: users.avatarUrl,
    })
    .from(lessonComments)
    .innerJoin(users, eq(lessonComments.userId, users.id))
    .where(eq(lessonComments.lessonId, lessonId))
    .orderBy(asc(lessonComments.createdAt))
    .all();
}

export function createComment(
  lessonId: number,
  userId: number,
  body: string,
  parentId: number | null = null
): LessonCommentWithUser | null {
  const inserted = db
    .insert(lessonComments)
    .values({ lessonId, userId, body, parentId })
    .returning()
    .get();

  if (!inserted) return null;

  const user = db
    .select({ name: users.name, avatarUrl: users.avatarUrl })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  return {
    ...inserted,
    userName: user?.name ?? "Unknown User",
    userAvatarUrl: user?.avatarUrl ?? null,
  };
}

export function editComment(
  commentId: number,
  userId: number,
  body: string
): LessonCommentWithUser | undefined {
  const comment = db
    .select({
      id: lessonComments.id,
      userId: lessonComments.userId,
    })
    .from(lessonComments)
    .where(eq(lessonComments.id, commentId))
    .get();

  if (!comment) return undefined;

  const user = db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!user) return undefined;

  const isAuthor = comment.userId === userId;
  const isAdmin = user.role === UserRole.Admin;

  if (!isAuthor && !isAdmin) return undefined;

  const updated = db
    .update(lessonComments)
    .set({ body, updatedAt: new Date().toISOString() })
    .where(eq(lessonComments.id, commentId))
    .returning()
    .get();

  if (!updated) return undefined;

  const userData = db
    .select({ name: users.name, avatarUrl: users.avatarUrl })
    .from(users)
    .where(eq(users.id, updated.userId))
    .get();

  return {
    ...updated,
    userName: userData?.name ?? "Unknown User",
    userAvatarUrl: userData?.avatarUrl ?? null,
  };
}

export function deleteComment(
  commentId: number,
  userId: number
): { id: number } | undefined {
  const comment = db
    .select({
      id: lessonComments.id,
      userId: lessonComments.userId,
      lessonId: lessonComments.lessonId,
    })
    .from(lessonComments)
    .where(eq(lessonComments.id, commentId))
    .get();

  if (!comment) return undefined;

  const user = db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!user) return undefined;

  const isAuthor = comment.userId === userId;
  const isAdmin = user.role === UserRole.Admin;

  let authorized = isAuthor || isAdmin;

  if (!authorized && user.role === UserRole.Instructor) {
    // Instructors may delete any comment on a lesson in their own course.
    const lesson = db
      .select({ moduleId: lessons.moduleId })
      .from(lessons)
      .where(eq(lessons.id, comment.lessonId))
      .get();

    if (lesson) {
      const module = db
        .select({ courseId: modules.courseId })
        .from(modules)
        .where(eq(modules.id, lesson.moduleId))
        .get();

      if (module) {
        const course = db
          .select({ instructorId: courses.instructorId })
          .from(courses)
          .where(eq(courses.id, module.courseId))
          .get();

        authorized = Boolean(course && course.instructorId === userId);
      }
    }
  }

  if (!authorized) return undefined;

  return db
    .delete(lessonComments)
    .where(eq(lessonComments.id, commentId))
    .returning({ id: lessonComments.id })
    .get();
}
