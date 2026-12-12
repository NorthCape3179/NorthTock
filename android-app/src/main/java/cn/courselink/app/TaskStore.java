package cn.courselink.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class TaskStore extends SQLiteOpenHelper {
    private static final String TABLE = "tasks";
    private static final String PROJECTS = "projects";
    private static final String SOMEDAY = "someday_items";
    private static final String SOMEDAY_RATING = "want_rating INTEGER NOT NULL DEFAULT 3 CHECK(want_rating BETWEEN 1 AND 5)";
    private static final String PHOTO_REFS = "photo_refs TEXT NOT NULL DEFAULT '[]'";
    private static final String[] SOMEDAY_WALL_COLUMNS = {
        "wall_x REAL", "wall_y REAL", "wall_angle INTEGER", "wall_fastener TEXT", "wall_color TEXT",
        "wall_stack INTEGER NOT NULL DEFAULT 0"
    };
    private static final String ADD_DAY_REMINDER = "ALTER TABLE tasks ADD COLUMN remind_day_before INTEGER NOT NULL"
        + " DEFAULT 0 CHECK(remind_day_before IN (0,1))";
    private static final String ADD_REPEAT_SCHEDULE = "ALTER TABLE tasks ADD COLUMN repeat_schedule TEXT NOT NULL"
        + " DEFAULT '{\"enabled\":false,\"rules\":[]}'";
    private static final String ADD_REPEAT_COMPLETED = "ALTER TABLE tasks ADD COLUMN repeat_completed TEXT NOT NULL DEFAULT '[]'";
    private static final String[] COLUMNS = {
        "_id", "title", "description", "course_name", "remark", "start_time", "deadline", "difficulty", "urgency",
        "completed", "project_id", "plan_time", "plan_precision", "remind_day_before", "repeat_schedule", "repeat_completed",
        "instant_time", "photo_refs"
    };
    private static final String[] TASK_FIELDS = java.util.stream.Stream.concat(Arrays.stream(COLUMNS),
        java.util.stream.Stream.of("checklist", "source_note", "finished_at", "finished_due")).toArray(String[]::new);
    private static TaskStore instance;

    private TaskStore(Context context) {
        super(context, "kelian-tasks.db", null, 12);
    }

    static synchronized TaskStore open(Context context) {
        if (instance == null) instance = new TaskStore(context.getApplicationContext());
        return instance;
    }

    @Override public void onConfigure(SQLiteDatabase db) {
        db.setForeignKeyConstraintsEnabled(true);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        createProjects(db);
        createTasks(db);
        db.execSQL("CREATE INDEX tasks_deadline_idx ON tasks (deadline, _id)");
        createSomeday(db);
        addPlanning(db);
    }

    private static void createTasks(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE tasks (_id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,"
            + " description TEXT NOT NULL, course_name TEXT NOT NULL, remark TEXT NOT NULL,"
            + " start_time INTEGER, deadline INTEGER CHECK(deadline>=start_time),"
            + " difficulty INTEGER NOT NULL CHECK(difficulty BETWEEN 1 AND 5),"
            + " urgency INTEGER NOT NULL CHECK(urgency BETWEEN 1 AND 5),"
            + " completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),"
            + " project_id INTEGER REFERENCES projects(_id) ON DELETE SET NULL,"
            + " plan_time INTEGER, plan_precision TEXT NOT NULL DEFAULT '',"
            + " remind_day_before INTEGER NOT NULL DEFAULT 0 CHECK(remind_day_before IN (0,1)),"
            + " repeat_schedule TEXT NOT NULL DEFAULT '{\"enabled\":false,\"rules\":[]}',"
            + " repeat_completed TEXT NOT NULL DEFAULT '[]', instant_time INTEGER, " + PHOTO_REFS + ")");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) addProjectsAndPlans(db);
        if (oldVersion < 3) db.execSQL(ADD_DAY_REMINDER);
        if (oldVersion < 4) db.execSQL(ADD_REPEAT_SCHEDULE);
        if (oldVersion < 5) db.execSQL(ADD_REPEAT_COMPLETED);
        if (oldVersion < 6) makeTaskTimesOptional(db);
        else if (oldVersion < 11) db.execSQL("ALTER TABLE tasks ADD COLUMN " + PHOTO_REFS);
        if (oldVersion < 7) createSomeday(db);
        else {
            if (oldVersion < 8) db.execSQL("ALTER TABLE someday_items ADD COLUMN " + SOMEDAY_RATING);
            if (oldVersion < 9) {
                db.execSQL("ALTER TABLE someday_items ADD COLUMN map_x REAL");
                db.execSQL("ALTER TABLE someday_items ADD COLUMN map_y REAL");
                db.execSQL("ALTER TABLE someday_items ADD COLUMN bubble_color TEXT");
            }
            if (oldVersion < 10) {
                for (String column : SOMEDAY_WALL_COLUMNS) db.execSQL("ALTER TABLE someday_items ADD COLUMN " + column);
            }
            if (oldVersion < 11) db.execSQL("ALTER TABLE someday_items ADD COLUMN " + PHOTO_REFS);
        }
        if (oldVersion < 12) addPlanning(db);
    }

    private static void addPlanning(SQLiteDatabase db) {
        db.execSQL("ALTER TABLE tasks ADD COLUMN checklist TEXT NOT NULL DEFAULT '[]'");
        db.execSQL("ALTER TABLE tasks ADD COLUMN source_note INTEGER REFERENCES someday_items(_id) ON DELETE SET NULL");
        db.execSQL("CREATE UNIQUE INDEX tasks_note_idx ON tasks(source_note)");
        db.execSQL("ALTER TABLE tasks ADD COLUMN finished_at INTEGER");
        db.execSQL("ALTER TABLE tasks ADD COLUMN finished_due INTEGER");
        db.execSQL("CREATE TABLE delays (task_id INTEGER NOT NULL REFERENCES tasks(_id) ON DELETE CASCADE,"
            + " changed_at INTEGER NOT NULL, previous_time INTEGER NOT NULL, new_time INTEGER NOT NULL)");
    }

    private static void addProjectsAndPlans(SQLiteDatabase db) {
        createProjects(db);
        db.execSQL("ALTER TABLE tasks ADD COLUMN project_id INTEGER REFERENCES projects(_id) ON DELETE SET NULL");
        db.execSQL("ALTER TABLE tasks ADD COLUMN plan_time INTEGER");
        db.execSQL("ALTER TABLE tasks ADD COLUMN plan_precision TEXT NOT NULL DEFAULT ''");
    }

    private static void createProjects(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE projects (_id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,"
            + " description TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',"
            + " archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)))");
    }

    private static void createSomeday(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE someday_items (_id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,"
            + " note TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','doing','done','dropped')), "
            + SOMEDAY_RATING + ", map_x REAL, map_y REAL, bubble_color TEXT, " + String.join(", ", SOMEDAY_WALL_COLUMNS)
            + ", " + PHOTO_REFS + ")");
    }

    private static void makeTaskTimesOptional(SQLiteDatabase db) {
        long sequence;
        try (var cursor = db.rawQuery("SELECT seq FROM sqlite_sequence WHERE name='tasks'", null)) {
            sequence = cursor.moveToFirst() ? cursor.getLong(0) : 0;
        }
        db.execSQL("ALTER TABLE tasks RENAME TO tasks_with_required_times");
        createTasks(db);
        String oldColumns = String.join(",", Arrays.copyOf(COLUMNS, COLUMNS.length - 2));
        db.execSQL("INSERT INTO tasks (" + oldColumns + ") SELECT " + oldColumns + " FROM tasks_with_required_times");
        db.execSQL("DROP TABLE tasks_with_required_times");
        if (sequence > 0) {
            // A deleted task ID can still be referenced by Android Calendar.
            var args = new Object[]{sequence};
            db.execSQL("UPDATE sqlite_sequence SET seq=MAX(seq, ?) WHERE name='tasks'", args);
            db.execSQL("INSERT INTO sqlite_sequence (name,seq) SELECT 'tasks', ?"
                + " WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='tasks')", args);
        }
        db.execSQL("CREATE INDEX tasks_deadline_idx ON tasks (deadline, _id)");
    }

    long save(long id, TaskData task, JSONArray photos, JSONArray steps, long source) throws JSONException {
        var values = new ContentValues();
        if (photos != null) values.put("photo_refs", photos.toString());
        values.put("title", task.title);
        if (steps != null) values.put("checklist", checklist(steps));
        if (id == 0 && source > 0) values.put("source_note", source);
        values.put("description", task.description);
        // Keep legacy course labels in existing rows, without exposing them in the task form.
        if (id == 0) values.put("course_name", "");
        values.put("remark", task.remark);
        values.put("start_time", task.startTime);
        values.put("deadline", task.deadline);
        values.put("difficulty", task.difficulty);
        values.put("urgency", task.urgency);
        if (task.projectId == 0) values.putNull("project_id");
        else values.put("project_id", task.projectId);
        values.put("plan_time", task.planTime);
        values.put("instant_time", task.instantTime);
        values.put("plan_precision", task.planPrecision);
        values.put("remind_day_before", task.remindDayBefore ? 1 : 0);
        values.put("repeat_schedule", task.repeatSchedule.toString());
        var db = getWritableDatabase();
        if (id == 0) {
            if (source > 0 && DatabaseUtils.longForQuery(db, "SELECT COUNT(*) FROM tasks WHERE source_note=?", idArg(source)) > 0) {
                throw new IllegalArgumentException("这条随手记已关联任务。");
            }
            return db.insertOrThrow(TABLE, null, values);
        }
        db.beginTransactionNonExclusive();
        try (var cursor = findTask(db, id, "repeat_completed", "deadline", "completed")) {
            if (cursor.getInt(2) == 0 && !cursor.isNull(1) && task.deadline != null && task.deadline > cursor.getLong(1)) {
                recordDelay(db, id, cursor.getLong(1), task.deadline);
            }
            var kept = RepeatSchedule.keepCompletions(task.repeatSchedule, new JSONArray(cursor.getString(0)));
            values.put("repeat_completed", kept.toString());
            requireFound(db.update(TABLE, values, "_id=?", idArg(id)));
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        return id;
    }

    void completeOccurrence(long id, int ruleId, long anchor, long time, boolean done) throws JSONException {
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try (var cursor = findTask(db, id, "repeat_schedule", "repeat_completed", "completed")) {
            if (cursor.getInt(2) == 1) throw new IllegalArgumentException("任务已完成，请先恢复整个任务。");
            var updated = RepeatSchedule.setCompleted(new JSONObject(cursor.getString(0)), new JSONArray(cursor.getString(1)),
                ruleId, anchor, time, done, ZoneId.systemDefault());
            var values = new ContentValues();
            values.put("repeat_completed", updated.toString());
            requireFound(db.update(TABLE, values, "_id=?", idArg(id)));
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    void enableRepeat(long id, boolean enabled) throws JSONException {
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try (var cursor = findTask(db, id, "repeat_schedule", "completed")) {
            var schedule = new JSONObject(cursor.getString(0));
            if (enabled && (cursor.getInt(1) == 1 || schedule.getJSONArray("rules").length() == 0)) {
                throw new IllegalArgumentException("请先恢复任务并添加循环提醒。");
            }
            var values = new ContentValues();
            values.put("repeat_schedule", schedule.put("enabled", enabled).toString());
            requireFound(db.update(TABLE, values, "_id=?", idArg(id)));
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private static Cursor findTask(SQLiteDatabase db, long id, String... columns) {
        var cursor = db.query(TABLE, columns, "_id=?", idArg(id), null, null, null);
        if (cursor.moveToFirst()) return cursor;
        cursor.close();
        throw new IllegalArgumentException("找不到这项任务。");
    }

    private static String checklist(JSONArray input) throws JSONException {
        var result = new JSONArray();
        for (int i = 0; i < input.length(); i++) {
            var step = input.getJSONObject(i);
            var title = TaskData.text(step.getString("title"), 160, "子任务");
            if (!title.isEmpty()) result.put(new JSONObject().put("title", title).put("done", step.optBoolean("done")));
        }
        return result.toString();
    }

    void saveChecklist(long id, JSONArray steps) throws JSONException {
        var values = new ContentValues();
        values.put("checklist", checklist(steps));
        requireFound(getWritableDatabase().update(TABLE, values, "_id=?", idArg(id)));
    }

    private void recordDelay(SQLiteDatabase db, long id, long before, long after) {
        db.execSQL("INSERT INTO delays VALUES(?,?,?,?)", new Object[]{ id, System.currentTimeMillis(), before, after });
    }

    void postpone(long id, String field, long previous, long next, boolean exact) {
        if (!Arrays.asList("deadline", "plan_time", "instant_time").contains(field)
            || next <= previous || next <= System.currentTimeMillis() || next > 253_402_300_799_000L) {
            throw new IllegalArgumentException("请选择比原时间更晚的未来时间。");
        }
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            var values = new ContentValues();
            values.put(field, next);
            if (field.equals("plan_time") && exact) values.put("plan_precision", "time");
            requireFound(db.update(TABLE, values, "_id=? AND completed=0 AND " + field + "=?",
                new String[]{Long.toString(id), Long.toString(previous)}));
            recordDelay(db, id, previous, next);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    JSONArray delays() {
        var result = new JSONArray();
        try (var rows = getReadableDatabase().rawQuery("SELECT changed_at FROM delays", null)) {
            while (rows.moveToNext()) result.put(rows.getLong(0));
        }
        return result;
    }

    void complete(long id, boolean done) {
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try (var row = findTask(db, id, "deadline", "completed")) {
            if (row.getInt(1) != (done ? 1 : 0)) {
                var values = new ContentValues();
                values.put("completed", done ? 1 : 0);
                if (done) values.put("finished_at", System.currentTimeMillis());
                else values.putNull("finished_at");
                if (done && !row.isNull(0)) values.put("finished_due", row.getLong(0));
                else values.putNull("finished_due");
                requireFound(db.update(TABLE, values, "_id=?", idArg(id)));
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    void delete(long id) {
        requireFound(getWritableDatabase().delete(TABLE, "_id=?", idArg(id)));
    }

    JSONArray tasks() throws JSONException {
        var all = new JSONArray();
        long now = System.currentTimeMillis();
        try (Cursor cursor = getReadableDatabase().query(TABLE, TASK_FIELDS, null, null, null, null, "deadline IS NULL, deadline, _id")) {
            while (cursor.moveToNext()) {
                boolean done = cursor.getInt(9) == 1;
                Long start = readTime(cursor, 5);
                Long deadline = readTime(cursor, 6);
                all.put(new JSONObject()
                    .put("id", cursor.getLong(0)).put("title", cursor.getString(1))
                    .put("description", cursor.getString(2)).put("course_name", cursor.getString(3))
                    .put("remark", cursor.getString(4)).put("start_time", start == null ? JSONObject.NULL : start)
                    .put("deadline", deadline == null ? JSONObject.NULL : deadline)
                    .put("difficulty", cursor.getInt(7)).put("urgency", cursor.getInt(8))
                    .put("project_id", cursor.getLong(10))
                    .put("plan_time", cursor.isNull(11) ? JSONObject.NULL : cursor.getLong(11))
                    .put("instant_time", cursor.isNull(16) ? JSONObject.NULL : cursor.getLong(16))
                    .put("plan_precision", cursor.getString(12))
                    .put("remind_day_before", cursor.getInt(13) == 1)
                    .put("repeat_schedule", new JSONObject(cursor.getString(14)))
                    .put("repeat_completed", new JSONArray(cursor.getString(15)))
                    .put("photos", new JSONArray(cursor.getString(17)))
                    .put("steps", new JSONArray(cursor.getString(18))).put("source_note", cursor.getLong(19))
                    .put("finished_at", readTime(cursor, 20)).put("finished_due", readTime(cursor, 21))
                    .put("completed", done).put("status", TaskData.status(start, deadline, done, now)));
            }
        }
        return all;
    }

    JSONArray calendarTasks(ZoneId zone) throws JSONException {
        var entries = new JSONArray();
        try (Cursor cursor = getReadableDatabase().query(TABLE,
            new String[]{"_id", "title", "course_name", "deadline", "completed", "plan_time", "remind_day_before",
                "repeat_schedule", "repeat_completed", "instant_time"},
            null, null, null, null, "_id")) {
            while (cursor.moveToNext()) {
                boolean completed = cursor.getInt(4) == 1;
                var task = new JSONObject().put("id", cursor.getLong(0)).put("title", cursor.getString(1))
                    .put("deadline_millis", cursor.isNull(3) ? JSONObject.NULL : cursor.getLong(3))
                    .put("completed", completed)
                    .put("plan_millis", cursor.isNull(5) ? JSONObject.NULL : cursor.getLong(5))
                    .put("instant_millis", cursor.isNull(9) ? JSONObject.NULL : cursor.getLong(9))
                    .put("remind_day_before", cursor.getInt(6) == 1);
                if (!completed) task.put("repeat_events", RepeatSchedule.calendarEvents(new JSONObject(cursor.getString(7)),
                    new JSONArray(cursor.getString(8)), zone));
                entries.put(task);
            }
        }
        return entries;
    }

    private static Long readTime(Cursor cursor, int index) {
        return cursor.isNull(index) ? null : cursor.getLong(index);
    }

    JSONArray projects() throws JSONException {
        var all = new JSONArray();
        try (var cursor = getReadableDatabase().query(PROJECTS,
            new String[]{"_id", "name", "description", "note", "archived"}, null, null, null, null, "archived, _id DESC")) {
            while (cursor.moveToNext()) {
                all.put(new JSONObject().put("id", cursor.getLong(0)).put("name", cursor.getString(1))
                    .put("description", cursor.getString(2)).put("note", cursor.getString(3))
                    .put("archived", cursor.getInt(4) == 1));
            }
        }
        return all;
    }

    long saveProject(long id, String name, String description, String note) {
        var values = new ContentValues();
        name = TaskData.text(name, 100, "项目名称");
        if (name.isEmpty()) throw new IllegalArgumentException("请输入项目名称。");
        values.put("name", name);
        values.put("description", TaskData.text(description, 1000, "项目简介"));
        values.put("note", TaskData.text(note, 6000, "项目笔记"));
        var db = getWritableDatabase();
        if (id == 0) return db.insertOrThrow(PROJECTS, null, values);
        requireProject(db.update(PROJECTS, values, "_id=?", idArg(id)));
        return id;
    }

    void archiveProject(long id, boolean archived) {
        var values = new ContentValues();
        values.put("archived", archived ? 1 : 0);
        requireProject(getWritableDatabase().update(PROJECTS, values, "_id=?", idArg(id)));
    }

    void deleteProject(long id) {
        requireProject(getWritableDatabase().delete(PROJECTS, "_id=?", idArg(id)));
    }

    JSONArray somedayItems() throws JSONException {
        var items = new JSONArray();
        try (var cursor = getReadableDatabase().query(SOMEDAY,
            new String[]{"_id", "title", "note", "status", "want_rating", "map_x", "map_y", "bubble_color",
                "wall_x", "wall_y", "wall_angle", "wall_fastener", "wall_color", "wall_stack", "photo_refs"},
            null, null, null, null, "_id DESC")) {
            while (cursor.moveToNext()) {
                items.put(new JSONObject().put("id", cursor.getLong(0)).put("title", cursor.getString(1))
                    .put("note", cursor.getString(2)).put("status", cursor.getString(3)).put("want_rating", cursor.getInt(4))
                    .put("map_x", cursor.isNull(5) ? JSONObject.NULL : cursor.getDouble(5))
                    .put("map_y", cursor.isNull(6) ? JSONObject.NULL : cursor.getDouble(6))
                    .put("bubble_color", cursor.isNull(7) ? JSONObject.NULL : cursor.getString(7))
                    .put("wall_x", cursor.isNull(8) ? JSONObject.NULL : cursor.getDouble(8))
                    .put("wall_y", cursor.isNull(9) ? JSONObject.NULL : cursor.getDouble(9))
                    .put("wall_angle", cursor.isNull(10) ? JSONObject.NULL : cursor.getInt(10))
                    .put("wall_fastener", cursor.isNull(11) ? JSONObject.NULL : cursor.getString(11))
                    .put("wall_color", cursor.isNull(12) ? JSONObject.NULL : cursor.getString(12))
                    .put("wall_stack", cursor.getLong(13)).put("photos", new JSONArray(cursor.getString(14))));
            }
        }
        return items;
    }

    long saveSomeday(long id, String title, String note, String status, int rating, String color,
                     JSONArray positions, JSONObject wallStyle, JSONArray photos) throws JSONException {
        title = TaskData.text(title, 100, "事项");
        if (title.isEmpty()) throw new IllegalArgumentException("请输入事项。");
        var values = new ContentValues();
        if (photos != null) values.put("photo_refs", photos.toString());
        values.put("title", title);
        values.put("note", TaskData.text(note, 1000, "简介"));
        if (!Arrays.asList("open", "doing", "done", "dropped").contains(status)) {
            throw new IllegalArgumentException("请选择有效的事项状态。");
        }
        values.put("status", status);
        if (rating < 1 || rating > 5) throw new IllegalArgumentException("想做程度请选择 1 到 5 星。");
        values.put("want_rating", rating);
        if (!color.matches("#[0-9a-fA-F]{6}")) throw new IllegalArgumentException("请选择有效的水球颜色。");
        values.put("bubble_color", color);
        if (wallStyle != null) readWallStyle(values, wallStyle);
        var db = getWritableDatabase();
        if (id == 0) return db.insertOrThrow(SOMEDAY, null, values);
        db.beginTransactionNonExclusive();
        try {
            requireFound(db.update(SOMEDAY, values, "_id=?", idArg(id)));
            if (positions != null) writeSomedayPositions(db, positions, "map_");
            db.setTransactionSuccessful();
            return id;
        } finally {
            db.endTransaction();
        }
    }

    private static void readWallStyle(ContentValues values, JSONObject style) throws JSONException {
        if (style.has("angle")) values.put("wall_angle", wallAngle(style));
        if (style.has("fastener")) {
            String fastener = style.getString("fastener");
            if (!Arrays.asList("pin", "sage-pin", "tape", "blue-tape").contains(fastener)) {
                throw new IllegalArgumentException("请选择有效的图钉或胶带。");
            }
            values.put("wall_fastener", fastener);
        }
        if (style.has("color")) {
            String color = style.getString("color");
            if (!color.matches("#[0-9a-fA-F]{6}")) throw new IllegalArgumentException("请选择有效的便签颜色。");
            values.put("wall_color", color);
        }
    }

    private static int wallAngle(JSONObject input) throws JSONException {
        int angle = input.getInt("angle");
        if (angle < -180 || angle > 180) throw new IllegalArgumentException("便签旋转角度无效。");
        return angle;
    }

    long placeSomedayWallNote(JSONObject placement) throws JSONException {
        var values = new ContentValues();
        if (placement.has("x")) readSomedayPosition(values, placement, "wall_");
        if (placement.has("angle")) values.put("wall_angle", wallAngle(placement));
        if (values.size() == 0) throw new IllegalArgumentException("便签摆放位置无效。");
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            long stack = DatabaseUtils.longForQuery(db, "SELECT COALESCE(MAX(wall_stack),0)+1 FROM someday_items", null);
            values.put("wall_stack", stack);
            requireFound(db.update(SOMEDAY, values, "_id=?", idArg(placement.getLong("id"))));
            db.setTransactionSuccessful();
            return stack;
        } finally {
            db.endTransaction();
        }
    }

    void saveSomedayPositions(JSONArray positions, boolean wall) throws JSONException {
        var db = getWritableDatabase();
        db.beginTransactionNonExclusive();
        try {
            writeSomedayPositions(db, positions, wall ? "wall_" : "map_");
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private static void writeSomedayPositions(SQLiteDatabase db, JSONArray positions, String prefix) throws JSONException {
        for (int i = 0; i < positions.length(); i++) {
            var position = positions.getJSONObject(i);
            var values = new ContentValues();
            readSomedayPosition(values, position, prefix);
            requireFound(db.update(SOMEDAY, values, "_id=?", idArg(position.getLong("id"))));
        }
    }

    private static void readSomedayPosition(ContentValues values, JSONObject position, String prefix) throws JSONException {
        double x = position.getDouble("x");
        double y = position.getDouble("y");
        if (!Double.isFinite(x) || !Double.isFinite(y)) throw new IllegalArgumentException("事项位置无效。");
        values.put(prefix + "x", x);
        values.put(prefix + "y", y);
    }

    void deleteSomeday(long id) {
        requireFound(getWritableDatabase().delete(SOMEDAY, "_id=?", idArg(id)));
    }

    Set<String> referencedPhotos() throws JSONException {
        var references = new HashSet<String>();
        try (var cursor = getReadableDatabase().rawQuery("SELECT photo_refs FROM tasks UNION ALL SELECT photo_refs FROM someday_items", null)) {
            while (cursor.moveToNext()) {
                var photos = new JSONArray(cursor.getString(0));
                for (int i = 0; i < photos.length(); i++) references.add(photos.getString(i));
            }
        }
        return references;
    }

    private static String[] idArg(long id) {
        if (id <= 0) throw new IllegalArgumentException("任务编号无效。");
        return new String[]{Long.toString(id)};
    }

    private static void requireFound(int affected) {
        if (affected != 1) throw new IllegalArgumentException("找不到这项任务。");
    }

    private static void requireProject(int affected) {
        if (affected != 1) throw new IllegalArgumentException("找不到这个项目。");
    }
}
