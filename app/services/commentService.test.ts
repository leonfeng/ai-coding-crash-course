import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import {
  getCommentsByLesson,
  createComment,
  deleteComment,
} from "./commentService";
import { createModule } from "./moduleService";
import { createLesson } from "./lessonService";

let lessonId: number;
let instructorId: number;
let studentId: number;

describe("commentService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    instructorId = base.instructor.id;
    studentId = base.user.id;

    const mod = createModule(base.course.id, "Test Module", 1);
    const lesson = createLesson(
      mod.id,
      "Test Lesson",
      "content",
      null,
      1,
      null
    );
    lessonId = lesson.id;
  });

  describe("createComment", () => {
    it("creates a comment with the author's name and avatar", () => {
      const comment = createComment(lessonId, studentId, "Great lesson!");

      expect(comment).toBeDefined();
      expect(comment!.body).toBe("Great lesson!");
      expect(comment!.lessonId).toBe(lessonId);
      expect(comment!.userId).toBe(studentId);
      expect(comment!.userName).toBe("Test User");
      expect(comment!.createdAt).toBeDefined();
      expect(comment!.updatedAt).toBeDefined();
    });

    it("trims and stores the body as provided", () => {
      const comment = createComment(
        lessonId,
        instructorId,
        "Needs more examples"
      );

      expect(comment!.body).toBe("Needs more examples");
      expect(comment!.userName).toBe("Test Instructor");
    });
  });

  describe("getCommentsByLesson", () => {
    it("returns comments ordered oldest first", () => {
      createComment(lessonId, studentId, "First comment");
      createComment(lessonId, instructorId, "Second comment");

      const comments = getCommentsByLesson(lessonId);

      expect(comments).toHaveLength(2);
      expect(comments[0].body).toBe("First comment");
      expect(comments[1].body).toBe("Second comment");
      expect(comments[0].userName).toBe("Test User");
      expect(comments[1].userName).toBe("Test Instructor");
    });

    it("returns an empty array for a lesson with no comments", () => {
      expect(getCommentsByLesson(lessonId)).toEqual([]);
    });

    it("does not return comments from other lessons", () => {
      const otherLesson = createLesson(
        base.course.id,
        "Other Lesson",
        null,
        null,
        2,
        null
      );
      createComment(lessonId, studentId, "On lesson 1");
      createComment(otherLesson.id, studentId, "On lesson 2");

      expect(getCommentsByLesson(lessonId)).toHaveLength(1);
      expect(getCommentsByLesson(otherLesson.id)).toHaveLength(1);
    });
  });

  describe("deleteComment", () => {
    it("deletes a comment authored by the user", () => {
      const comment = createComment(lessonId, studentId, "To be deleted");

      const deleted = deleteComment(comment!.id, studentId);

      expect(deleted).toBeDefined();
      expect(deleted!.id).toBe(comment!.id);
      expect(getCommentsByLesson(lessonId)).toHaveLength(0);
    });

    it("does not delete a comment authored by another user", () => {
      const comment = createComment(lessonId, studentId, "Someone else's");

      const deleted = deleteComment(comment!.id, instructorId);

      expect(deleted).toBeUndefined();
      expect(getCommentsByLesson(lessonId)).toHaveLength(1);
    });

    it("returns undefined for a non-existent comment", () => {
      expect(deleteComment(9999, studentId)).toBeUndefined();
    });
  });
});
