import { and, eq, asc } from "drizzle-orm";
import { db } from "~/db";
import { lessonComments, users } from "~/db/schema";

// ─── Lesson Comment Service ───
// Handles comments on individual lessons.
// Uses positional parameters (project convention).

export type LessonCommentWithUser = {
  id: number;
  lessonId: number;
  userId: number;
  body: string;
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
  body: string
): LessonCommentWithUser | null {
  const inserted = db
    .insert(lessonComments)
    .values({ lessonId, userId, body })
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

export function deleteComment(
  commentId: number,
  userId: number
): { id: number } | undefined {
  return db
    .delete(lessonComments)
    .where(
      and(eq(lessonComments.id, commentId), eq(lessonComments.userId, userId))
    )
    .returning({ id: lessonComments.id })
    .get();
}
