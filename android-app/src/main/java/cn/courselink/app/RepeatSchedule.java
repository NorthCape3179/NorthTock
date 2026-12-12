package cn.courselink.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.Month;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.Locale;
import java.util.TreeSet;

final class RepeatSchedule {
    private static final String[] WEEKDAYS = {"MO", "TU", "WE", "TH", "FR", "SA", "SU"};
    private static final DateTimeFormatter EX_DATE = DateTimeFormatter.ofPattern("uuuuMMdd'T'HHmmss'Z'", Locale.ROOT)
        .withZone(ZoneOffset.UTC);

    private RepeatSchedule() {}

    static JSONObject normalize(JSONObject schedule) throws JSONException {
        var normalized = new JSONArray();
        boolean enabled = schedule != null && schedule.optBoolean("enabled");
        var rules = schedule == null ? null : schedule.optJSONArray("rules");
        if (rules == null || rules.length() == 0) {
            if (enabled) throw new IllegalArgumentException("请添加至少一条循环提醒。");
        } else {
            var ids = new HashSet<Integer>();
            var schedules = new HashSet<String>();
            for (int i = 0; i < rules.length(); i++) {
                var source = rules.getJSONObject(i);
                int id = source.optInt("id");
                int hour = source.optInt("hour", -1);
                int minute = source.optInt("minute", -1);
                long anchor = source.optLong("anchor", -1);
                String frequency = source.optString("frequency");
                int weekDay = frequency.equals("weekly") ? source.optInt("weekday") : 0;
                int day = frequency.equals("monthly") || frequency.equals("yearly") ? source.optInt("day") : 0;
                int month = frequency.equals("yearly") ? source.optInt("month") : 0;
                if (id < 1 || !ids.add(id) || hour < 0 || hour > 23 || minute < 0 || minute > 59
                    || anchor < 0 || anchor > 253_402_300_799_000L) {
                    throw new IllegalArgumentException("请检查循环提醒的时间。");
                }
                String rule = recurrence(frequency, weekDay, day, month);
                if (!schedules.add(rule + "/" + hour + ":" + minute)) {
                    throw new IllegalArgumentException("有两条循环提醒的时间和频率相同。");
                }
                normalized.put(new JSONObject().put("id", id).put("frequency", frequency).put("hour", hour)
                    .put("minute", minute).put("weekday", weekDay).put("day", day).put("month", month).put("anchor", anchor));
            }
        }
        return new JSONObject().put("enabled", enabled).put("rules", normalized);
    }

    private static String recurrence(String frequency, int weekDay, int day, int month) {
        switch (frequency) {
            case "daily": return "FREQ=DAILY";
            case "weekly":
                if (weekDay >= 1 && weekDay <= 7) return "FREQ=WEEKLY;BYDAY=" + WEEKDAYS[weekDay - 1];
                break;
            case "monthly":
                if (day >= 1 && day <= 31) return "FREQ=MONTHLY;BYMONTHDAY=" + day;
                break;
            case "yearly":
                if (month >= 1 && month <= 12 && day >= 1 && day <= Month.of(month).maxLength()) {
                    return "FREQ=YEARLY;BYMONTH=" + month + ";BYMONTHDAY=" + day;
                }
                break;
        }
        throw new IllegalArgumentException("请选择有效的循环频率和日期。");
    }

    static JSONArray calendarEvents(JSONObject schedule, JSONArray completed, ZoneId zone) throws JSONException {
        var events = new JSONArray();
        if (!schedule.optBoolean("enabled")) return events;
        var rules = schedule.getJSONArray("rules");
        for (int i = 0; i < rules.length(); i++) {
            var rule = rules.getJSONObject(i);
            String frequency = rule.getString("frequency");
            int weekDay = rule.getInt("weekday");
            int day = rule.getInt("day");
            int month = rule.getInt("month");
            var anchor = Instant.ofEpochMilli(rule.getLong("anchor"));
            var time = LocalTime.of(rule.getInt("hour"), rule.getInt("minute"));
            var date = anchor.atZone(zone).toLocalDate();
            while (true) {
                if (matchesDate(date, frequency, weekDay, day, month)) {
                    var starts = date.atTime(time).atZone(zone);
                    if (starts.toLocalTime().equals(time) && !starts.toInstant().isBefore(anchor)) {
                        events.put(new JSONObject().put("id", rule.getInt("id"))
                            .put("start_millis", starts.toInstant().toEpochMilli())
                            .put("rrule", recurrence(frequency, weekDay, day, month))
                            .put("exdate", exclusionDates(rule, completed, zone)));
                        break;
                    }
                }
                date = date.plusDays(1);
            }
        }
        return events;
    }

    static JSONArray keepCompletions(JSONObject schedule, JSONArray completed) throws JSONException {
        var kept = new JSONArray();
        var rules = schedule.getJSONArray("rules");
        for (int i = 0; i < completed.length(); i++) {
            var occurrence = completed.getJSONObject(i);
            if (findRule(rules, occurrence.getInt("rule_id"), occurrence.getLong("anchor")) != null) kept.put(occurrence);
        }
        return kept;
    }

    static JSONArray setCompleted(JSONObject schedule, JSONArray completed, int ruleId, long anchor,
                                  long time, boolean done, ZoneId zone) throws JSONException {
        var rule = findRule(schedule.getJSONArray("rules"), ruleId, anchor);
        if (!schedule.optBoolean("enabled") || rule == null || !matchesOccurrence(rule, time, zone)) {
            throw new IllegalArgumentException("这次循环提醒已变更，请重新选择。");
        }
        var updated = new JSONArray();
        for (int i = 0; i < completed.length(); i++) {
            var occurrence = completed.getJSONObject(i);
            if (!sameRule(occurrence, rule) || occurrence.getLong("time") != time) updated.put(occurrence);
        }
        if (done) updated.put(new JSONObject().put("rule_id", ruleId).put("anchor", anchor).put("time", time));
        return updated;
    }

    private static JSONObject findRule(JSONArray rules, int id, long anchor) throws JSONException {
        for (int i = 0; i < rules.length(); i++) {
            var rule = rules.getJSONObject(i);
            if (rule.getInt("id") == id && rule.getLong("anchor") == anchor) return rule;
        }
        return null;
    }

    private static boolean sameRule(JSONObject occurrence, JSONObject rule) throws JSONException {
        return occurrence.getInt("rule_id") == rule.getInt("id") && occurrence.getLong("anchor") == rule.getLong("anchor");
    }

    private static String exclusionDates(JSONObject rule, JSONArray completed, ZoneId zone) throws JSONException {
        var dates = new TreeSet<String>();
        for (int i = 0; i < completed.length(); i++) {
            var occurrence = completed.getJSONObject(i);
            long time = occurrence.getLong("time");
            if (sameRule(occurrence, rule) && matchesOccurrence(rule, time, zone)) {
                dates.add(EX_DATE.format(Instant.ofEpochMilli(time)));
            }
        }
        return dates.isEmpty() ? null : String.join(",", dates);
    }

    static boolean matchesOccurrence(JSONObject rule, long time, ZoneId zone) throws JSONException {
        if (time < rule.getLong("anchor") || time > 253_402_300_799_000L) return false;
        var occurrence = Instant.ofEpochMilli(time).atZone(zone);
        var expected = LocalTime.of(rule.getInt("hour"), rule.getInt("minute"));
        return occurrence.toLocalTime().equals(expected)
            && matchesDate(occurrence.toLocalDate(), rule.getString("frequency"), rule.getInt("weekday"),
                rule.getInt("day"), rule.getInt("month"));
    }

    private static boolean matchesDate(LocalDate date, String frequency, int weekDay, int day, int month) {
        switch (frequency) {
            case "daily": return true;
            case "weekly": return date.getDayOfWeek().getValue() == weekDay;
            case "monthly": return date.getDayOfMonth() == day;
            case "yearly": return date.getMonthValue() == month && date.getDayOfMonth() == day;
            default: throw new IllegalArgumentException("请选择有效的循环频率。");
        }
    }
}
