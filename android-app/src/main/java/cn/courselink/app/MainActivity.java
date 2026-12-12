package cn.courselink.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Point;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String ROUTE = "route";
    private static final int CALENDAR_PERMISSION = 10;
    private static final int PICK_PHOTOS = 11;
    private static final java.util.concurrent.ExecutorService PHOTO_WORK = Executors.newSingleThreadExecutor();

    private FrameLayout frame;
    private WebView web;
    private android.app.AlertDialog widgetPreview;
    private boolean ready;
    private String pendingRoute;
    private LocalCalendar calendar;
    private PhotoLibrary photos;
    private int pendingPhotoRequest;
    private boolean keyboardVisible;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        var store = TaskStore.open(this);
        calendar = new LocalCalendar(this, store);
        photos = new PhotoLibrary(getApplicationContext());
        PHOTO_WORK.execute(() -> {
            try { photos.removeStaleDrafts(store); }
            catch (Exception ignored) {}
        });
        frame = new FrameLayout(this);
        frame.setBackgroundColor(0xfff5f8fc);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                var keyboard = insets.getInsets(WindowInsets.Type.ime());
                setKeyboardVisible(insets.isVisible(WindowInsets.Type.ime()));
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }

        web = new WebView(this);
        web.setBackgroundColor(0xfff5f8fc);
        var settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                renderKeyboardState();
                ready = true;
                deliverRoute();
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                var url = request.getUrl();
                String path = url.getPath();
                if ("https".equals(url.getScheme()) && HOST.equals(url.getHost()) && path != null) {
                    try {
                        if (path.startsWith("/photos/")) {
                            var photo = photos.open(path);
                            if (photo != null) return new WebResourceResponse("image/jpeg", null, photo);
                        } else {
                            String type = contentType(path);
                            if (type != null) return new WebResourceResponse(type,
                                type.startsWith("image/") || type.startsWith("font/") ? null : "UTF-8",
                                getAssets().open(path.substring(1)));
                        }
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Collections.emptyMap(),
                    new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(store), "KelianNative");
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        if (Build.VERSION.SDK_INT < 30) observeKeyboardOnOlderAndroid(frame);
        applyDisplay();
        String route = saved == null ? widgetRoute(getIntent()) : saved.getString(ROUTE, "");
        web.loadUrl(HOME + route);
    }

    private String widgetRoute(Intent intent) {
        if (!"cn.courselink.app.WIDGET".equals(intent.getAction()) || intent.getData() == null) return "";
        String path = intent.getData().getPath();
        if (path == null || !path.matches("/(home|new|task/[0-9]{1,18})")) return "";
        return "#" + path.substring(1);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        pendingRoute = widgetRoute(intent);
        if (widgetPreview != null && !pendingRoute.isEmpty()) widgetPreview.dismiss();
        deliverRoute();
    }

    private void deliverRoute() {
        if (!ready || pendingRoute == null || pendingRoute.isEmpty()) return;
        web.evaluateJavascript("window.openWidgetRoute?.(" + JSONObject.quote(pendingRoute) + ")", null);
        pendingRoute = null;
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        applyDisplay();
        PlannerWidget.refresh(this);
    }

    private void applyDisplay() {
        if (web == null) return;
        boolean dark = PlannerWidget.dark(this);
        int color = dark ? 0xff101926 : 0xfff5f8fc;
        frame.setBackgroundColor(color);
        web.setBackgroundColor(color);
        var window = getWindow();
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            var bars = window.getInsetsController();
            int flags = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (bars != null) bars.setSystemBarsAppearance(dark ? 0 : flags, flags);
        } else {
            window.getDecorView().setSystemUiVisibility(dark ? 0 :
                android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        if (ready) web.evaluateJavascript("window.refreshAppearance?.()", null);
    }

    private void observeKeyboardOnOlderAndroid(FrameLayout frame) {
        var visible = new Rect();
        var display = new Point();
        int minKeyboardHeight = Math.round(100 * getResources().getDisplayMetrics().density);
        frame.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
            var insets = frame.getRootWindowInsets();
            if (insets != null && insets.getSystemWindowInsetBottom() - insets.getStableInsetBottom() > minKeyboardHeight) {
                setKeyboardVisible(true);
                return;
            }
            frame.getWindowVisibleDisplayFrame(visible);
            getWindowManager().getDefaultDisplay().getSize(display);
            setKeyboardVisible(!isInMultiWindowMode() && display.y - visible.bottom > minKeyboardHeight);
        });
    }

    private void setKeyboardVisible(boolean visible) {
        if (keyboardVisible == visible) return;
        keyboardVisible = visible;
        renderKeyboardState();
    }

    private void renderKeyboardState() {
        if (web != null) {
            web.evaluateJavascript("document.documentElement?.classList.toggle('keyboard-open'," + keyboardVisible + ")", null);
        }
    }

    @Override protected void onSaveInstanceState(Bundle output) {
        String current = web.getUrl();
        if (current != null && current.startsWith(HOME + "#")) output.putString(ROUTE, current.substring(HOME.length()));
        super.onSaveInstanceState(output);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_PHOTOS || pendingPhotoRequest == 0) return;
        int request = pendingPhotoRequest;
        pendingPhotoRequest = 0;
        var selected = new LinkedHashSet<Uri>();
        if (resultCode == RESULT_OK && data != null) {
            var multiple = data.getClipData();
            if (multiple != null) {
                for (int i = 0; i < multiple.getItemCount(); i++) {
                    Uri uri = multiple.getItemAt(i).getUri();
                    if (uri != null) selected.add(uri);
                }
            }
            if (data.getData() != null) selected.add(data.getData());
        }
        PHOTO_WORK.execute(() -> {
            var imported = new JSONArray();
            int failed = 0;
            for (Uri uri : selected) {
                try { imported.put(photos.importPhoto(uri)); }
                catch (IOException | RuntimeException error) { failed++; }
            }
            photoResult(request, imported, failed);
        });
    }

    private void photoResult(int request, JSONArray imported, int failed) {
        runOnUiThread(() -> {
            if (web == null || isFinishing()) return;
            web.evaluateJavascript("window.kelianPhotoResult?.(" + request + "," + imported + "," + failed + ")", null);
        });
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        applyDisplay();
        PlannerWidget.refresh(this);
        calendar.update(this::calendarChanged);
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.kelianBack?.())", handled -> {
            if (!"true".equals(handled)) super.onBackPressed();
        });
    }

    @Override protected void onDestroy() {
        if (widgetPreview != null) widgetPreview.dismiss();
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CALENDAR_PERMISSION) {
            calendarChanged();
            calendar.update(this::calendarChanged);
        }
    }

    private void calendarChanged() {
        runOnUiThread(() -> {
            if (web != null && !isFinishing()) web.evaluateJavascript("window.kelianCalendarChanged?.()", null);
        });
    }

    private void syncTaskCalendar(long id, int attempt) {
        PlannerWidget.refresh(this);
        calendar.updateWithResult(result -> runOnUiThread(() -> {
            if (web == null || isFinishing()) return;
            web.evaluateJavascript("window.kelianTaskCalendarResult?.(" + id + "," + attempt + ","
                + JSONObject.quote(result.status) + "," + JSONObject.quote(result.message) + ")", null);
            web.evaluateJavascript("window.kelianCalendarChanged?.()", null);
        }));
    }

    private static String contentType(String path) {
        if ("/index.html".equals(path)) return "text/html";
        if ("/coast.svg".equals(path)) return "image/svg+xml";
        if ("/app.css".equals(path)) return "text/css";
        if ("/brand.png".equals(path) || "/someday-paper.png".equals(path)) return "image/png";
        if ("/someday-felt.jpg".equals(path)) return "image/jpeg";
        if ("/LXGWWenKaiLite-Regular.ttf".equals(path)) return "font/ttf";
        if ("/planner.js".equals(path) || "/app.js".equals(path) || "/date-picker.js".equals(path) || "/home-greeting.js".equals(path) || "/photos.js".equals(path)
            || "/agenda.js".equals(path) || "/repeat.js".equals(path) || "/choices.js".equals(path)
            || "/someday.js".equals(path) || "/someday-map.js".equals(path)
            || "/someday-colors.js".equals(path) || "/someday-layout.js".equals(path)) return "text/javascript";
        return null;
    }

    private interface Operation { Object execute() throws Exception; }

    private static Long optionalTime(JSONObject data, String key) throws org.json.JSONException {
        return data.isNull(key) ? null : data.getLong(key);
    }

    private static String result(Operation action) {
        try {
            return new JSONObject().put("ok", true).put("data", action.execute()).toString();
        } catch (IllegalArgumentException error) {
            return error(error.getMessage());
        } catch (Exception error) {
            return error("操作暂未完成，请重试。");
        }
    }

    private static String error(String message) {
        return "{\"ok\":false,\"message\":" + JSONObject.quote(message) + "}";
    }

    public final class Bridge {
        private final TaskStore store;

        Bridge(TaskStore store) { this.store = store; }

        @JavascriptInterface public String display() {
            return result(() -> {
                var prefs = getSharedPreferences("display", MODE_PRIVATE);
                return new JSONObject().put("mode", prefs.getString("mode","auto"))
                    .put("motion", prefs.getBoolean("motion",true)).put("dark", PlannerWidget.dark(MainActivity.this));
            });
        }

        @JavascriptInterface public String setDisplay(String mode, boolean motion) {
            return result(() -> {
                if (!mode.matches("auto|dark|light")) throw new IllegalArgumentException("无效的外观选项");
                getSharedPreferences("display", MODE_PRIVATE).edit().putString("mode",mode).putBoolean("motion",motion).apply();
                runOnUiThread(MainActivity.this::applyDisplay);
                PlannerWidget.refresh(MainActivity.this);
                return true;
            });
        }

        @JavascriptInterface public void pinWidget(boolean due) {
            var context = MainActivity.this;
            PHOTO_WORK.execute(() -> {
                try {
                    var options = new Bundle();
                    options.putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 156);
                    var views = PlannerWidget.build(context, due, options, store.tasks());
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        try {
                            boolean night = PlannerWidget.dark(context);
                            int theme = night ? android.R.style.Theme_Material_Dialog_Alert : android.R.style.Theme_Material_Light_Dialog_Alert;
                            int dp = Math.round(156 * getResources().getDisplayMetrics().density);
                            var box = new FrameLayout(context);
                            box.addView(views.apply(context, box), new FrameLayout.LayoutParams(-1, dp));
                            widgetPreview = new android.app.AlertDialog.Builder(context, theme)
                                .setTitle("桌面小组件预览").setView(box)
                                .setPositiveButton("添加到桌面", (dialog, which) -> requestWidget(due))
                                .setNegativeButton("关闭", null).setOnDismissListener(d -> widgetPreview = null).show();
                        } catch (RuntimeException e) {
                            android.util.Log.w("NorthTock","Widget preview",e);
                            android.widget.Toast.makeText(context, "无法预览小组件", android.widget.Toast.LENGTH_SHORT).show();
                        }
                    });
                } catch (Exception e) {
                    android.util.Log.w("NorthTock", "Widget data unavailable",e);
                }
            });
        }

        private void requestWidget(boolean due) {
                var context = MainActivity.this;
                var manager = android.appwidget.AppWidgetManager.getInstance(context);
                try {
                    if (manager.isRequestPinAppWidgetSupported()
                        && manager.requestPinAppWidget(PlannerWidget.provider(context, due), null, null)) return;
                } catch (RuntimeException ignored) {}
                android.widget.Toast.makeText(context, "请在桌面长按空白处，添加 NorthTock 小组件", android.widget.Toast.LENGTH_LONG).show();
        }

        @JavascriptInterface public String tasks() {
            return result(store::tasks);
        }

        @JavascriptInterface public void pickPhotos(int request) {
            runOnUiThread(() -> {
                if (pendingPhotoRequest != 0) {
                    photoResult(request, new JSONArray(), 1);
                    return;
                }
                var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
                    .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    pendingPhotoRequest = request;
                    startActivityForResult(intent, PICK_PHOTOS);
                } catch (android.content.ActivityNotFoundException error) {
                    pendingPhotoRequest = 0;
                    photoResult(request, new JSONArray(), 1);
                }
            });
        }

        @JavascriptInterface public String save(String input, int attempt) {
            return result(() -> {
                var data = new JSONObject(input);
                var task = new TaskData(data.getString("title"), data.optString("description"),
                    data.optString("course_name"), data.optString("remark"), optionalTime(data, "start_time"),
                    optionalTime(data, "deadline"), data.getInt("difficulty"), data.getInt("urgency"),
                    data.optLong("project_id"), optionalTime(data, "plan_time"), optionalTime(data, "instant_time"),
                    data.optString("plan_precision"), data.optBoolean("remind_day_before"),
                    RepeatSchedule.normalize(data.optJSONObject("repeat_schedule")));
                long id = store.save(data.optLong("id"), task, photos.references(data.optJSONArray("photos")),
                    data.optJSONArray("steps"), data.optLong("source_note"));
                syncTaskCalendar(id, attempt);
                return id;
            });
        }

        @JavascriptInterface public String checklist(long id, String json) {
            return result(() -> {
                store.saveChecklist(id, new JSONArray(json));
                return true;
            });
        }

        @JavascriptInterface public String postpone(long id, String field, long previous, long next, boolean exact, int attempt) {
            return result(() -> {
                store.postpone(id, field, previous, next, exact);
                syncTaskCalendar(id, attempt);
                return true;
            });
        }

        @JavascriptInterface public String delays() {
            return result(store::delays);
        }

        @JavascriptInterface public String projects() {
            return result(store::projects);
        }

        @JavascriptInterface public String somedayItems() {
            return result(store::somedayItems);
        }

        @JavascriptInterface public String somedayAppearance() {
            return result(() -> getSharedPreferences("someday-ui", MODE_PRIVATE).getString("appearance", "bubbles"));
        }

        @JavascriptInterface public String setSomedayAppearance(String appearance) {
            return result(() -> {
                if (!appearance.equals("bubbles") && !appearance.equals("wall") && !appearance.equals("list")) {
                    throw new IllegalArgumentException("请选择可用的随手记主题。");
                }
                getSharedPreferences("someday-ui", MODE_PRIVATE).edit().putString("appearance", appearance).apply();
                return appearance;
            });
        }

        @JavascriptInterface public String saveSomeday(String input) {
            return result(() -> {
                var data = new JSONObject(input);
                return store.saveSomeday(data.optLong("id"), data.getString("title"),
                    data.optString("note"), data.getString("status"), data.getInt("want_rating"),
                    data.getString("bubble_color"), data.optJSONArray("positions"), data.optJSONObject("wall_style"),
                    photos.references(data.optJSONArray("photos")));
            });
        }

        @JavascriptInterface public String saveSomedayPositions(String input) {
            return result(() -> {
                store.saveSomedayPositions(new org.json.JSONArray(input), false);
                return true;
            });
        }

        @JavascriptInterface public String saveSomedayWallPositions(String input) {
            return result(() -> {
                store.saveSomedayPositions(new org.json.JSONArray(input), true);
                return true;
            });
        }

        @JavascriptInterface public String placeSomedayWallNote(String input) {
            return result(() -> store.placeSomedayWallNote(new JSONObject(input)));
        }

        @JavascriptInterface public String deleteSomeday(long id) {
            return result(() -> {
                store.deleteSomeday(id);
                return id;
            });
        }

        @JavascriptInterface public void retryTaskCalendar(long id, int attempt) {
            syncTaskCalendar(id, attempt);
        }

        @JavascriptInterface public String saveProject(String input) {
            return result(() -> {
                var data = new JSONObject(input);
                return store.saveProject(data.optLong("id"), data.getString("name"), data.optString("description"),
                    data.optString("note"));
            });
        }

        @JavascriptInterface public String archiveProject(long id, boolean archived) {
            return result(() -> {
                store.archiveProject(id, archived);
                return id;
            });
        }

        @JavascriptInterface public String removeProject(long id) {
            return result(() -> {
                store.deleteProject(id);
                return id;
            });
        }

        @JavascriptInterface public String enableRepeat(long id, boolean enabled) {
            return result(() -> {
                store.enableRepeat(id, enabled);
                PlannerWidget.refresh(MainActivity.this);
                calendar.update(MainActivity.this::calendarChanged);
                return id;
            });
        }

        @JavascriptInterface public String completeOccurrence(long id, int ruleId, long anchor, long time, boolean done) {
            return result(() -> {
                store.completeOccurrence(id, ruleId, anchor, time, done);
                PlannerWidget.refresh(MainActivity.this);
                calendar.update(MainActivity.this::calendarChanged);
                return id;
            });
        }

        @JavascriptInterface public String complete(long id, boolean done) {
            return result(() -> {
                store.complete(id, done);
                PlannerWidget.refresh(MainActivity.this);
                calendar.update(MainActivity.this::calendarChanged);
                return id;
            });
        }

        @JavascriptInterface public String remove(long id) {
            return result(() -> {
                store.delete(id);
                PlannerWidget.refresh(MainActivity.this);
                calendar.update(MainActivity.this::calendarChanged);
                return id;
            });
        }

        @JavascriptInterface public String calendar() {
            return result(calendar::state);
        }

        @JavascriptInterface public void requestCalendar() {
            runOnUiThread(() -> requestPermissions(new String[]{
                Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR
            }, CALENDAR_PERMISSION));
        }

        @JavascriptInterface public String setCalendar(long id, boolean enabled) {
            return result(() -> {
                calendar.set(id, enabled, MainActivity.this::calendarChanged);
                return calendar.state();
            });
        }

        @JavascriptInterface public void updateCalendar() {
            calendar.update(MainActivity.this::calendarChanged);
        }
    }
}
