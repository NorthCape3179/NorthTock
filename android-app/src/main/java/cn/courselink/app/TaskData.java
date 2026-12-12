package cn.courselink.app;

import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;

final class TaskData {
    private static final long FIRST_TIME = -62_135_596_800_000L;
    private static final long LAST_TIME = 253_402_300_799_000L;
    private static final List<String> PLAN_PRECISIONS = Arrays.asList("day", "morning", "afternoon", "evening", "time");
    final String title;
    final String description;
    final String course;
    final String remark;
    final Long startTime;
    final Long deadline;
    final long projectId;
    final Long planTime;
    final Long instantTime;
    final String planPrecision;
    final boolean remindDayBefore;
    final JSONObject repeatSchedule;
    final int difficulty;
    final int urgency;

    TaskData(String title, String description, String course, String remark,
             Long startTime, Long deadline, int difficulty, int urgency, long projectId,
             Long planTime, Long instantTime, String planPrecision, boolean remindDayBefore, JSONObject repeatSchedule) {
        this.title = text(title, 100, "任务标题");
        if (this.title.isEmpty()) throw new IllegalArgumentException("请输入任务标题。");
        this.description = text(description, 2000, "任务内容");
        this.course = text(course, 50, "课程");
        this.remark = text(remark, 1000, "备注");
        if (!validTime(startTime) || !validTime(deadline) || startTime != null && deadline != null && deadline < startTime) {
            throw new IllegalArgumentException("请选择有效的开始和截止时间。截止时间应在开始时间之后或与其相同。");
        }
        this.startTime = startTime;
        this.deadline = deadline;
        this.difficulty = rating(difficulty);
        this.urgency = rating(urgency);
        if (projectId < 0) throw new IllegalArgumentException("请选择有效的个人项目。");
        if (planTime != null && (!validTime(planTime) || !PLAN_PRECISIONS.contains(planPrecision))) {
            throw new IllegalArgumentException("请选择有效的预计去做时间。");
        }
        if (!validTime(instantTime)) throw new IllegalArgumentException("请选择有效的定时提醒时间。");
        this.projectId = projectId;
        this.planTime = planTime;
        this.instantTime = instantTime;
        this.planPrecision = planTime == null ? "" : planPrecision;
        this.remindDayBefore = deadline != null && remindDayBefore;
        this.repeatSchedule = repeatSchedule;
    }

    private static boolean validTime(Long time) {
        return time == null || FIRST_TIME <= time && time <= LAST_TIME;
    }

    static String status(Long start, Long end, boolean completed, long now) {
        if (completed) return "COMPLETED";
        if (start != null && now < start) return "NOT_STARTED";
        if (end != null && now > end) return "OVERDUE";
        return start == null ? "PENDING" : "IN_PROGRESS";
    }

    static String text(String value, int max, String label) {
        String clean = value.trim();
        if (clean.codePointCount(0, clean.length()) > max) {
            throw new IllegalArgumentException(label + "最多填写 " + max + " 个字。");
        }
        return clean;
    }

    private static int rating(int value) {
        if (value < 1 || value > 5) throw new IllegalArgumentException("请选择 1 到 5 星。");
        return value;
    }
}
