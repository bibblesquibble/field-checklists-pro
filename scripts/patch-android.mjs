import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const ANDROID_MAIN = path.join(ROOT_DIR, 'android', 'app', 'src', 'main');
const MANIFEST_PATH = path.join(ANDROID_MAIN, 'AndroidManifest.xml');
const FILE_PATHS_XML = path.join(ANDROID_MAIN, 'res', 'xml', 'file_paths.xml');
const MAIN_ACTIVITY_JAVA = path.join(
  ANDROID_MAIN,
  'java',
  'com',
  'bibblesquibble',
  'fieldchecklists',
  'MainActivity.java'
);

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
];

const SHARE_INTENT_FILTER = `            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>`;

const FILE_PATHS_CONTENT = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <files-path name="my_files" path="." />
    <cache-path name="my_cache" path="." />
    <external-files-path name="my_external_files" path="." />
    <external-cache-path name="my_external_cache" path="." />
    <external-path name="my_images" path="." />
</paths>
`;

const MAIN_ACTIVITY_CONTENT = `package com.bibblesquibble.fieldchecklists;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private String pendingShareText = null;
    private String pendingShareId = null;
    private int shareSeq = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Android 15/16 edge-to-edge safe-area inset handling with #0f1f38 navy chrome
        int navy = Color.parseColor("#0f1f38");
        getWindow().setStatusBarColor(navy);
        getWindow().setNavigationBarColor(navy);
        getWindow().getDecorView().setBackgroundColor(navy);

        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        View root = findViewById(android.R.id.content);
        if (root != null) {
            root.setBackgroundColor(navy);
            ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(root);
        }

        captureShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureShareIntent(intent);
        dispatchPendingShare();
    }

    @Override
    public void onStart() {
        super.onStart();
        dispatchPendingShare();
    }

    @Override
    public void onResume() {
        super.onResume();
        dispatchPendingShare();
    }

    private void captureShareIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        String type = intent.getType();
        if (Intent.ACTION_SEND.equals(action) && type != null && type.startsWith("text/")) {
            String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String combined = null;

            if (sharedText != null && !sharedText.trim().isEmpty()) {
                if (subject != null && !subject.trim().isEmpty() && !sharedText.contains(subject.trim())) {
                    combined = subject.trim() + "\\n" + sharedText.trim();
                } else {
                    combined = sharedText.trim();
                }
            } else if (subject != null && !subject.trim().isEmpty()) {
                combined = subject.trim();
            }

            if (combined != null) {
                shareSeq += 1;
                pendingShareText = combined;
                pendingShareId = "android-share-" + System.currentTimeMillis() + "-" + shareSeq;
                // Clear extra so configuration changes do not re-trigger the same share
                intent.removeExtra(Intent.EXTRA_TEXT);
                intent.removeExtra(Intent.EXTRA_SUBJECT);
            }
        }
    }

    private void dispatchPendingShare() {
        if (pendingShareText == null || getBridge() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        if (webView == null) {
            return;
        }
        final String payload = pendingShareText;
        final String shareId = pendingShareId != null ? pendingShareId : "android-share";
        final String quotedPayload = JSONObject.quote(payload);
        final String quotedId = JSONObject.quote(shareId);

        final String js =
            "(function(text, id){" +
            "  try {" +
            "    window.__FCP_SEEN_SHARE_IDS__ = window.__FCP_SEEN_SHARE_IDS__ || {};" +
            "    if (window.__FCP_SEEN_SHARE_IDS__[id]) { return 'handled'; }" +
            "    window.__FCP_PENDING_SHARES__ = window.__FCP_PENDING_SHARES__ || [];" +
            "    if (typeof window.__FCP_RECEIVE_SHARE__ === 'function') {" +
            "      window.__FCP_SEEN_SHARE_IDS__[id] = true;" +
            "      window.__FCP_RECEIVE_SHARE__(text);" +
            "      return 'delivered';" +
            "    }" +
            "    window.__FCP_SEEN_SHARE_IDS__[id] = true;" +
            "    window.__FCP_PENDING_SHARES__.push(text);" +
            "    return 'queued';" +
            "  } catch (e) { return 'error'; }" +
            "})(" + quotedPayload + ", " + quotedId + ");";

        webView.post(() -> {
            webView.evaluateJavascript(js, (result) -> {
                if (result != null && (result.contains("delivered") || result.contains("handled"))) {
                    if (shareId.equals(pendingShareId)) {
                        pendingShareText = null;
                        pendingShareId = null;
                    }
                }
            });
            // Cold-start safety retry after JS bundle boots
            webView.postDelayed(() -> {
                if (shareId.equals(pendingShareId) && pendingShareText != null) {
                    webView.evaluateJavascript(js, (retryResult) -> {
                        if (retryResult != null && (retryResult.contains("delivered") || retryResult.contains("handled"))) {
                            if (shareId.equals(pendingShareId)) {
                                pendingShareText = null;
                                pendingShareId = null;
                            }
                        }
                    });
                }
            }, 900);
        });
    }
}
`;

async function patchAndroidManifest() {
  let xml = await fs.readFile(MANIFEST_PATH, 'utf8');

  // 1. Ensure required permissions exist
  for (const perm of REQUIRED_PERMISSIONS) {
    if (!xml.includes(perm)) {
      const permTag = `    <uses-permission android:name="${perm}" />\n`;
      if (xml.includes('</manifest>')) {
        xml = xml.replace('</manifest>', `${permTag}</manifest>`);
      }
    }
  }

  // 2. Ensure android:launchMode="singleTask" on MainActivity
  if (xml.includes('android:launchMode=')) {
    xml = xml.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
  } else {
    xml = xml.replace(
      /(<activity\b[^>]*android:name="[^"]*MainActivity"[^>]*)/,
      '$1\n            android:launchMode="singleTask"'
    );
  }

  // 3. Ensure ACTION_SEND text/plain intent-filter exists inside MainActivity
  if (!xml.includes('android.intent.action.SEND')) {
    const mainActivityCloseRe = /(<activity\b[^>]*android:name="[^"]*MainActivity"[\s\S]*?)(<\/activity>)/;
    if (mainActivityCloseRe.test(xml)) {
      xml = xml.replace(mainActivityCloseRe, `$1${SHARE_INTENT_FILTER}\n        $2`);
    } else {
      throw new Error('Could not locate MainActivity block in AndroidManifest.xml');
    }
  }

  await fs.writeFile(MANIFEST_PATH, xml, 'utf8');
  console.log(`[patch-android] Patched ${MANIFEST_PATH}`);
}

async function patchFilePathsXml() {
  await fs.mkdir(path.dirname(FILE_PATHS_XML), { recursive: true });
  await fs.writeFile(FILE_PATHS_XML, FILE_PATHS_CONTENT, 'utf8');
  console.log(`[patch-android] Wrote ${FILE_PATHS_XML}`);
}

async function patchMainActivity() {
  await fs.mkdir(path.dirname(MAIN_ACTIVITY_JAVA), { recursive: true });
  await fs.writeFile(MAIN_ACTIVITY_JAVA, MAIN_ACTIVITY_CONTENT, 'utf8');
  console.log(`[patch-android] Wrote ${MAIN_ACTIVITY_JAVA}`);
}

async function main() {
  try {
    await fs.access(MANIFEST_PATH);
  } catch {
    console.error(`[patch-android] Android project not found at ${ANDROID_MAIN}. Run "npx cap add android" first.`);
    process.exit(1);
  }

  await patchAndroidManifest();
  await patchFilePathsXml();
  await patchMainActivity();
  console.log('[patch-android] All Android patches applied successfully.');
}

main().catch((err) => {
  console.error('[patch-android] Failed:', err);
  process.exit(1);
});
