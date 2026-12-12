package cn.courselink.app;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.UUID;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;

final class PhotoLibrary {
    private static final int IMAGE_SIZE = 1920;
    private static final int THUMB_SIZE = 384;
    private static final Pattern ID = Pattern.compile("[0-9a-f]{32}");
    private static final Pattern REQUEST = Pattern.compile("/photos/([0-9a-f]{32})(-thumb)?\\.jpg");
    private final File directory;
    private final ContentResolver resolver;

    PhotoLibrary(Context context) {
        directory = new File(context.getFilesDir(), "entry-photos");
        resolver = context.getContentResolver();
    }

    FileInputStream open(String path) throws IOException {
        var match = REQUEST.matcher(path);
        return match.matches() ? new FileInputStream(file(match.group(1), match.group(2) != null)) : null;
    }

    private File file(String id, boolean thumbnail) {
        return new File(directory, id + (thumbnail ? "-thumb.jpg" : ".jpg"));
    }

    JSONArray references(JSONArray input) throws JSONException {
        if (input == null) return null;
        var photos = new JSONArray();
        var seen = new HashSet<String>();
        for (int i = 0; i < input.length(); i++) {
            String id = input.getString(i);
            if (!ID.matcher(id).matches() || !file(id, false).isFile() || !file(id, true).isFile()) {
                throw new IllegalArgumentException("有照片无法读取，请重新添加。");
            }
            if (seen.add(id)) photos.put(id);
        }
        return photos;
    }

    String importPhoto(Uri uri) throws IOException {
        if (!"content".equals(uri.getScheme())) throw new IOException("无法读取此照片。");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("无法保存照片。");
        String id = UUID.randomUUID().toString().replace("-", "");
        Bitmap image = decode(uri);
        Bitmap thumb = null;
        try {
            thumb = scaled(image, THUMB_SIZE);
            write(image, file(id, false), 88);
            write(thumb, file(id, true), 82);
            return id;
        } catch (IOException | RuntimeException error) {
            file(id, false).delete();
            file(id, true).delete();
            throw error;
        } finally {
            if (thumb != null && thumb != image) thumb.recycle();
            image.recycle();
        }
    }

    private Bitmap decode(Uri uri) throws IOException {
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri), (decoder, info, source) -> {
                var size = info.getSize();
                float ratio = Math.min(1f, (float) IMAGE_SIZE / Math.max(size.getWidth(), size.getHeight()));
                decoder.setTargetSize(Math.max(1, Math.round(size.getWidth() * ratio)),
                    Math.max(1, Math.round(size.getHeight() * ratio)));
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
        }
        var options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (var input = resolver.openInputStream(uri)) {
            BitmapFactory.decodeStream(input, null, options);
        }
        if (options.outWidth <= 0 || options.outHeight <= 0) throw new IOException("无法识别照片格式。");
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > IMAGE_SIZE * 2) {
            options.inSampleSize *= 2;
        }
        options.inJustDecodeBounds = false;
        Bitmap bitmap;
        try (var input = resolver.openInputStream(uri)) {
            bitmap = BitmapFactory.decodeStream(input, null, options);
        }
        if (bitmap == null) throw new IOException("无法读取照片。");
        int orientation = ExifInterface.ORIENTATION_NORMAL;
        try (var input = resolver.openInputStream(uri)) {
            if (input != null) orientation = new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, orientation);
        } catch (IOException ignored) {}
        Bitmap resized = scaled(bitmap, IMAGE_SIZE);
        if (resized != bitmap) bitmap.recycle();
        var matrix = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: matrix.setScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: matrix.setRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: matrix.setScale(1, -1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: matrix.setRotate(90); matrix.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_90: matrix.setRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: matrix.setRotate(-90); matrix.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_270: matrix.setRotate(-90); break;
            default: return resized;
        }
        Bitmap oriented = Bitmap.createBitmap(resized, 0, 0, resized.getWidth(), resized.getHeight(), matrix, true);
        if (oriented != resized) resized.recycle();
        return oriented;
    }

    private static Bitmap scaled(Bitmap image, int longest) {
        float ratio = (float) longest / Math.max(image.getWidth(), image.getHeight());
        return ratio >= 1 ? image : Bitmap.createScaledBitmap(image, Math.max(1, Math.round(image.getWidth() * ratio)),
            Math.max(1, Math.round(image.getHeight() * ratio)), true);
    }

    private void write(Bitmap image, File target, int quality) throws IOException {
        File temp = File.createTempFile("photo-", ".tmp", directory);
        try {
            try (var output = new FileOutputStream(temp)) {
                if (!image.compress(Bitmap.CompressFormat.JPEG, quality, output)) throw new IOException("无法保存照片。");
            }
            if (!temp.renameTo(target)) throw new IOException("无法保存照片。");
        } finally {
            temp.delete();
        }
    }

    void removeStaleDrafts(TaskStore store) throws JSONException {
        File[] files = directory.listFiles();
        if (files == null || files.length == 0) return;
        var references = store.referencedPhotos();
        long threshold = System.currentTimeMillis() - 86_400_000L;
        for (File file : files) {
            var match = REQUEST.matcher("/photos/" + file.getName());
            if (file.lastModified() < threshold && (file.getName().endsWith(".tmp")
                || (match.matches() && !references.contains(match.group(1))))) file.delete();
        }
    }
}
