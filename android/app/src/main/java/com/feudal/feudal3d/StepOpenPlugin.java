package com.feudal.feudal3d;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * STEP/STP「打开方式」桥：manifest 的 VIEW intent-filter 把系统选择器带进
 * MainActivity，webview 读不了 content://，这里把流拷到 cache 再交给 JS 消费。
 * 冷启动在 load() 摘启动 intent，热启动走 handleOnNewIntent → stepFileOpen 事件；
 * 两种情况都只记 URI，JS 主动 consume() 时才真正复制，避免误拷大文件。
 */
@CapacitorPlugin(name = "StepOpen")
public class StepOpenPlugin extends Plugin {

    private Uri pendingUri;

    @Override
    public void load() {
        stash(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (stash(intent)) {
            notifyListeners("stepFileOpen", new JSObject());
        }
    }

    private boolean stash(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return false;
        Uri uri = intent.getData();
        if (uri == null) return false;
        pendingUri = uri;
        return true;
    }

    @PluginMethod
    public void consume(PluginCall call) {
        Uri uri = pendingUri;
        pendingUri = null;
        JSObject ret = new JSObject();
        if (uri == null) {
            call.resolve(ret);
            return;
        }
        try {
            String name = displayName(uri);
            File dir = new File(getContext().getCacheDir(), "step-open");
            if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建缓存目录");
            File out = new File(dir, System.currentTimeMillis() + "-" + name.replaceAll("[^A-Za-z0-9._-]", "_"));
            try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                 FileOutputStream fos = new FileOutputStream(out)) {
                if (in == null) throw new IOException("无法读取文件流");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) >= 0) fos.write(buf, 0, n);
            }
            ret.put("path", Uri.fromFile(out).toString());
            ret.put("name", name);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("读取 STEP 文件失败：" + e.getMessage(), e);
        }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) {
                    String name = c.getString(i);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
            /* 查不到显示名就用路径段 */
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "model.step";
    }
}
