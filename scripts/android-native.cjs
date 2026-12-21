// Writes MainActivity.java with a JavascriptInterface bridge ("LomaAndroid") that hands images
// received via SEND / SEND_MULTIPLE / VIEW intents (content:// or file://) to the web app as base64.
// Also sets launchMode=singleTask so a second share reuses the open app. Run after `cap add/sync`.
const fs = require("fs");
const path = require("path");
const main = path.join(__dirname, "..", "android", "app", "src", "main");
if (!fs.existsSync(main)) { console.log("android/ non trovato: esegui prima `npx cap add android`"); process.exit(0); }
const dir = path.join(main, "java", "com", "loma", "viewer");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "MainActivity.java"), `package com.loma.viewer;

import android.content.ClipData;
import androidx.core.content.FileProvider;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebView;
import com.getcapacitor.BridgeWebViewClient;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private final List<JSONObject> readyFiles = new ArrayList<>();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        cleanCache();
        WebView wv = getBridge().getWebView();
        wv.addJavascriptInterface(new Bridge(), "LomaAndroid");
        wv.setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                Log.i(TAG, "pagina caricata: " + url);
                pushToJs();
            }
        });
        handleIntent(getIntent());
    }

    private static final String TAG = "LomaAndroid";
    private static final int FTP_FOLDER_REQUEST = 4701;
    private static final String FTP_TREE_URI = "loma_ftp_tree_uri";
    private static final String FTP_TREE_DISPLAY = "loma_ftp_tree_display";

    private android.content.SharedPreferences ftpPrefs() {
        return getSharedPreferences("loma_ftp", MODE_PRIVATE);
    }

    private void folderPicked(String display, String error) {
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(
            "window.__lomaOnFolderPicked && window.__lomaOnFolderPicked(" + JSONObject.quote(display) + "," + JSONObject.quote(error) + ")", null));
    }

    private String folderDisplay(Uri tree) {
        String id = DocumentsContract.getTreeDocumentId(tree);
        int colon = id.indexOf(':');
        if (colon >= 0) return (id.substring(0, colon).equalsIgnoreCase("primary") ? "Memoria interna" : "Scheda SD")
            + (id.length() > colon + 1 ? " / " + id.substring(colon + 1) : "");
        return nameOf(DocumentsContract.buildDocumentUriUsingTree(tree, id));
    }

    private String ftpDisplayDir() {
        return ftpPrefs().getString(FTP_TREE_URI, "").isEmpty()
            ? "Memoria interna / Immagini / LoMa FTP" : ftpPrefs().getString(FTP_TREE_DISPLAY, "Cartella selezionata");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CARD_REQUEST) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) { camSet("idle", ""); return; }
            Uri card = data.getData();
            try { getContentResolver().takePersistableUriPermission(card, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) {}
            ftpPrefs().edit().putString(CARD_TREE, card.toString()).apply();
            camSet("scanning", "");
            new Thread(() -> camScanCard(card)).start();
            return;
        }
        if (requestCode != FTP_FOLDER_REQUEST || resultCode != RESULT_OK || data == null || data.getData() == null) return;
        Uri tree = data.getData();
        try {
            int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if ((flags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) throw new java.io.IOException("La cartella non consente la scrittura");
            getContentResolver().takePersistableUriPermission(tree, flags);
            String display = folderDisplay(tree);
            String old = ftpPrefs().getString(FTP_TREE_URI, "");
            if (!ftpPrefs().edit().putString(FTP_TREE_URI, tree.toString()).putString(FTP_TREE_DISPLAY, display).commit())
                throw new java.io.IOException("Impossibile memorizzare la cartella");
            if (!old.isEmpty() && !old.equals(tree.toString())) releaseTree(old);
            folderPicked(display, "");
        } catch (Exception e) { folderPicked("", "Cartella non selezionata: " + e.getMessage()); }
    }

    private void releaseTree(String tree) {
        try { getContentResolver().releasePersistableUriPermission(Uri.parse(tree), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); }
        catch (Exception ignored) {}
    }

    // Pushes pending files to window.__lomaReceiveSharedFiles (cold start + onNewIntent); polling still works.
    private void pushToJs() {
        runOnUiThread(() -> {
            String json;
            synchronized (readyFiles) {
                if (readyFiles.isEmpty()) return;
                JSONArray out = new JSONArray();
                for (JSONObject o : readyFiles) out.put(o);
                json = out.toString();
            }
            String js = "(function(j){if(window.__lomaReceiveSharedFiles){window.__lomaReceiveSharedFiles(j);return 'ok';}return 'wait';})(" + JSONObject.quote(json) + ")";
            getBridge().getWebView().evaluateJavascript(js, res -> {
                Log.i(TAG, "push a JS: " + res);
                if (res != null && res.contains("ok")) synchronized (readyFiles) { readyFiles.clear(); }
            });
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
        pushToJs();
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Log.i(TAG, "intent ricevuto, action=" + action + " type=" + intent.getType());
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action) && !Intent.ACTION_VIEW.equals(action)) return;
        LinkedHashSet<Uri> uris = new LinkedHashSet<>();
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) uris.add(u);
            }
        }
        if (intent.hasExtra(Intent.EXTRA_STREAM)) {
            try {
                ArrayList<Parcelable> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) for (Parcelable p : list) if (p instanceof Uri) uris.add((Uri) p);
            } catch (Exception ignored) {}
            try {
                Parcelable p = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (p instanceof Uri) uris.add((Uri) p);
            } catch (Exception ignored) {}
        }
        if (intent.getData() != null) uris.add(intent.getData());
        Log.i(TAG, "uri trovati: " + uris.size());
        for (Uri u : uris) {
            try {
                getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception e) { Log.i(TAG, "permesso persistente non disponibile per " + u); }
            JSONObject o = read(u);
            if (o != null) synchronized (readyFiles) { readyFiles.add(o); }
        }
        intent.setAction(null);
        intent.setData(null);
        intent.setClipData(null);
        intent.removeExtra(Intent.EXTRA_STREAM);
    }

    private File cacheDir() {
        File d = new File(getCacheDir(), "shared_photos");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    // Removes files left over from previous sessions so the device doesn't fill up.
    private void cleanCache() {
        File[] old = cacheDir().listFiles();
        if (old != null) for (File f : old) f.delete();
    }

    private int seq = 0;

    // Streams the Uri straight to cache (no full-file Base64 in RAM); JS later reads it in chunks.
    private JSONObject read(Uri u) {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            if (in == null) return null;
            String name = nameOf(u);
            String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
            String id = String.valueOf(++seq);
            File out = new File(cacheDir(), "shared_" + System.currentTimeMillis() + "_" + id + "_" + safe);
            long total = 0;
            try (OutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) > 0) { os.write(buf, 0, n); total += n; }
            }
            Log.i(TAG, "copiato " + u + " -> " + out.getName() + " byte=" + total);
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("name", name);
            String t = getContentResolver().getType(u);
            o.put("type", t != null ? t : "");
            o.put("size", total);
            o.put("path", out.getAbsolutePath());
            synchronized (cached) { cached.put(id, out); }
            return o;
        } catch (Exception e) {
            Log.e(TAG, "copia fallita " + u, e);
            return null;
        }
    }

    private final java.util.HashMap<String, File> cached = new java.util.HashMap<>();
    private final java.util.HashMap<String, File> outgoing = new java.util.HashMap<>();
    private final java.util.HashMap<String, String> outMime = new java.util.HashMap<>();
    private final java.util.HashMap<String, java.io.OutputStream> outStreams = new java.util.HashMap<>();
    private static volatile long lastShareSweep = 0;
    private void closeOut(String id) {
        java.io.OutputStream os; synchronized (outgoing) { os = outStreams.remove(id); }
        if (os != null) try { os.close(); } catch (Exception e) { Log.e(TAG, "closeOut", e); }
    }

    private String nameOf(Uri u) {
        if ("content".equals(u.getScheme())) {
            try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (i >= 0) return c.getString(i);
                }
            } catch (Exception ignored) {}
        }
        String s = u.getLastPathSegment();
        return s != null ? s : "condivisa.jpg";
    }

    private class Bridge {
        @JavascriptInterface
        public String takeFiles() {
            synchronized (readyFiles) {
                JSONArray out = new JSONArray();
                for (JSONObject o : readyFiles) out.put(o);
                readyFiles.clear();
                Log.i(TAG, "takeFiles: " + out.length() + " file");
                return out.toString();
            }
        }

        @JavascriptInterface
        public String getFileList() {
            synchronized (readyFiles) {
                JSONArray out = new JSONArray();
                for (JSONObject o : readyFiles) out.put(o);
                return out.toString();
            }
        }

        @JavascriptInterface
        public String getFileChunk(String id, int offset, int length) {
            File f;
            Uri cu; synchronized (catUris) { cu = catUris.get(id); }
            if (cu != null) {
                if (length <= 0) return "";
                try (android.os.ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(cu, "r");
                     java.io.FileInputStream in = new java.io.FileInputStream(pfd.getFileDescriptor())) {
                    in.getChannel().position(offset);
                    byte[] b = new byte[length]; int got = 0, n;
                    while (got < length && (n = in.read(b, got, length - got)) > 0) got += n;
                    return Base64.encodeToString(b, 0, got, Base64.NO_WRAP);
                } catch (Exception e) { Log.e(TAG, "chunk catalogo fallito " + id, e); return ""; }
            }
            synchronized (cached) { f = cached.get(id); }
            if (f == null || length <= 0) return "";
            try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
                r.seek(offset);
                byte[] b = new byte[(int) Math.min(length, Math.max(0, r.length() - offset))];
                r.readFully(b);
                return Base64.encodeToString(b, Base64.NO_WRAP);
            } catch (Exception e) {
                Log.e(TAG, "chunk fallito " + id, e);
                return "";
            }
        }

        @JavascriptInterface
        public String shareBegin(String name, String mime) {
            try {
                File d = new File(getCacheDir(), "share_out");
                d.mkdirs();
                long now = System.currentTimeMillis();
                if (now - lastShareSweep > 600000) {
                    lastShareSweep = now;
                    final File dd = d;
                    new Thread(() -> { File[] old = dd.listFiles(); if (old != null) for (File x : old) if (System.currentTimeMillis() - x.lastModified() > 3600000) x.delete(); }).start();
                }
                String safe = (name == null ? "foto.jpg" : name).replaceAll("[^A-Za-z0-9._-]", "_");
                File f = new File(d, System.currentTimeMillis() + "_" + safe);
                f.createNewFile();
                String id = "s" + (++seq);
                java.io.OutputStream os = new java.io.BufferedOutputStream(new FileOutputStream(f), 1 << 20);
                synchronized (outgoing) { outgoing.put(id, f); outMime.put(id, mime == null ? "image/*" : mime); outStreams.put(id, os); }
                return id;
            } catch (Exception e) { Log.e(TAG, "shareBegin", e); return ""; }
        }

        @JavascriptInterface
        public boolean shareChunk(String id, String b64) {
            java.io.OutputStream os; synchronized (outgoing) { os = outStreams.get(id); }
            if (os == null) return false;
            try { os.write(Base64.decode(b64, Base64.DEFAULT)); return true; }
            catch (Exception e) { Log.e(TAG, "shareChunk", e); return false; }
        }

        @JavascriptInterface
        public boolean shareCommit(String id) {
            File f; String mime;
            closeOut(id); synchronized (outgoing) { f = outgoing.remove(id); mime = outMime.remove(id); }
            if (f == null) return false;
            try {
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(f.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, "Condividi foto");
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> startActivity(chooser));
                Log.i(TAG, "condivisione avviata " + f.getName() + " " + mime);
                return true;
            } catch (Exception e) { Log.e(TAG, "shareCommit", e); return false; }
        }

        // Sends the uploaded file straight to one installed app (setPackage); falls back to the chooser if missing.
        @JavascriptInterface
        public boolean shareCommitTo(String id, String pkg) {
            File f; String mime;
            closeOut(id); synchronized (outgoing) { f = outgoing.remove(id); mime = outMime.remove(id); }
            if (f == null) return false;
            try {
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(f.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                Intent direct = new Intent(send).setPackage(pkg);
                runOnUiThread(() -> {
                    try { startActivity(direct); Log.i(TAG, "inviato direttamente a " + pkg); }
                    catch (Exception e) {
                        Log.i(TAG, pkg + " non installata, apro il menu");
                        Intent ch = Intent.createChooser(send, "Condividi foto");
                        ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        try { startActivity(ch); } catch (Exception e2) { Log.e(TAG, "chooser", e2); }
                    }
                });
                return true;
            } catch (Exception e) { Log.e(TAG, "shareCommitTo", e); return false; }
        }

        // Sends a photo and the complete selected prompt together to an external AI app.
        @JavascriptInterface
        public boolean shareCommitPrompt(String id, String pkg, String text) {
            File f; String mime;
            closeOut(id); synchronized (outgoing) { f = outgoing.remove(id); mime = outMime.remove(id); }
            if (f == null) return false;
            try {
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime == null ? "image/*" : mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                send.setClipData(ClipData.newRawUri(f.getName(), uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                runOnUiThread(() -> {
                    // Clipboard holds only the photo; the full prompt travels in EXTRA_TEXT.
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newUri(getContentResolver(), "LoMa Photo", uri));
                    if (pkg != null && !pkg.isEmpty()) {
                        try { startActivity(new Intent(send).setPackage(pkg)); return; } catch (Exception e) { Log.i(TAG, "AI app unavailable; use chooser"); }
                    }
                    Intent chooser = Intent.createChooser(send, "Invia foto e prompt");
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    try { startActivity(chooser); } catch (Exception e) { Log.e(TAG, "prompt chooser", e); }
                });
                return true;
            } catch (Exception e) { Log.e(TAG, "shareCommitPrompt", e); return false; }
        }

        // Sends several uploaded files at once (ACTION_SEND_MULTIPLE + ClipData); pkg optional, chooser fallback.
        @JavascriptInterface
        public boolean shareCommitMulti(String idsCsv, String pkg) {
            java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
            ClipData clip = null;
            String common = null;
            try {
                for (String id : (idsCsv == null ? "" : idsCsv).split(",")) {
                    if (id.isEmpty()) continue;
                    File f; String mime;
                    closeOut(id); synchronized (outgoing) { f = outgoing.remove(id); mime = outMime.remove(id); }
                    if (f == null) continue;
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                    uris.add(uri);
                    if (clip == null) clip = ClipData.newRawUri(f.getName(), uri); else clip.addItem(new ClipData.Item(uri));
                    if (mime == null) mime = "image/*";
                    if (common == null) common = mime;
                    else if (!common.equals(mime)) common = (common.startsWith("image/") && mime.startsWith("image/")) ? "image/*" : "*/*";
                }
                if (uris.isEmpty()) return false;
                Intent send = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                send.setType(common);
                if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                send.setClipData(clip);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                final Intent fs = send;
                runOnUiThread(() -> {
                    if (pkg != null && !pkg.isEmpty()) {
                        try { startActivity(new Intent(fs).setPackage(pkg)); return; } catch (Exception e) { Log.i(TAG, pkg + " non installata, apro il menu"); }
                    }
                    Intent ch = Intent.createChooser(fs, "Condividi foto");
                    ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    try { startActivity(ch); } catch (Exception e2) { Log.e(TAG, "chooser", e2); }
                });
                Log.i(TAG, "condivisione multipla avviata: " + uris.size() + " file");
                return true;
            } catch (Exception e) { Log.e(TAG, "shareCommitMulti", e); return false; }
        }

        // Copies an uploaded file into Pictures/LoMa (MediaStore on Android 10+, MediaScanner before) so it shows in Galleria.
        @JavascriptInterface
        public boolean saveCommit(String id, String name) {
            File f; String mime;
            closeOut(id); synchronized (outgoing) { f = outgoing.remove(id); mime = outMime.remove(id); }
            if (f == null) return false;
            String display = (name == null || name.isEmpty()) ? f.getName() : name;
            try {
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues v = new android.content.ContentValues();
                    v.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, display);
                    v.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                    // Photos go to Pictures/LoMa; anything else (the XMP archive) to Download/LoMa, which the Images collection refuses.
                    boolean photo = mime != null && mime.startsWith("image/");
                    v.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, (photo ? android.os.Environment.DIRECTORY_PICTURES : android.os.Environment.DIRECTORY_DOWNLOADS) + "/LoMa");
                    v.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri dest = getContentResolver().insert(photo ? android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI : android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (dest == null) return false;
                    try (OutputStream os = getContentResolver().openOutputStream(dest); InputStream in = new java.io.FileInputStream(f)) {
                        byte[] buf = new byte[1 << 16]; int n;
                        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    }
                    v.clear();
                    v.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(dest, v, null, null);
                } else {
                    File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "LoMa");
                    dir.mkdirs();
                    File out = new File(dir, display);
                    try (OutputStream os = new FileOutputStream(out); InputStream in = new java.io.FileInputStream(f)) {
                        byte[] buf = new byte[1 << 16]; int n;
                        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    }
                    android.media.MediaScannerConnection.scanFile(MainActivity.this, new String[]{ out.getAbsolutePath() }, new String[]{ mime }, null);
                }
                f.delete();
                Log.i(TAG, "salvato in Immagini/LoMa: " + display);
                return true;
            } catch (Exception e) { Log.e(TAG, "saveCommit", e); return false; }
        }

        @JavascriptInterface
        public void releaseFile(String id) {
            File f;
            synchronized (catUris) { catUris.remove(id); }
            synchronized (cached) { f = cached.remove(id); }
            if (f != null && !ftpKeep.contains(id)) f.delete();
        }

        @JavascriptInterface
        public String camScan() {
            android.hardware.usb.UsbDevice d = camFind();
            if (d == null) return "none";
            runOnUiThread(() -> camStartUsb(d));
            return "usb";
        }

        @JavascriptInterface
        public void cardPick() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                    String saved = ftpPrefs().getString(CARD_TREE, "");
                    if (android.os.Build.VERSION.SDK_INT >= 26 && !saved.isEmpty()) intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(saved));
                    startActivityForResult(intent, CARD_REQUEST);
                } catch (Exception e) { camSet("error", "Impossibile aprire il selettore: " + e.getMessage()); }
            });
        }

        // Reads the card chosen last time straight away (persisted grant): no Android picker.
        @JavascriptInterface
        public boolean cardScanSaved() {
            try {
                String saved = ftpPrefs().getString(CARD_TREE, "");
                if (saved.isEmpty()) return false;
                Uri card = Uri.parse(saved);
                boolean granted = false;
                for (android.content.UriPermission p : getContentResolver().getPersistedUriPermissions())
                    if (p.getUri().equals(card) && p.isReadPermission()) granted = true;
                if (!granted) return false;
                try (Cursor c = getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(card, DocumentsContract.getTreeDocumentId(card)),
                    new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID}, null, null, null)) {
                    if (c == null) return false;
                }
                camSet("scanning", "");
                new Thread(() -> camScanCard(card)).start();
                return true;
            } catch (Exception e) { Log.i(TAG, "scheda salvata non raggiungibile: " + e.getMessage()); return false; }
        }

        @JavascriptInterface
        public String camStatus() {
            try {
                JSONObject o = new JSONObject();
                int n; synchronized (camItems) { n = camItems.size(); }
                o.put("state", camState); o.put("error", camError); o.put("source", camSource);
                int listed; synchronized (camList) { listed = camList.size(); }
                o.put("done", camDone); o.put("total", camTotal); o.put("count", n);
                o.put("listed", listed); o.put("listing", camListing); o.put("staged", camStaged);
                JSONArray sl = new JSONArray(); synchronized (camSlots) { for (String x : camSlots) sl.put(x); } o.put("slots", sl);
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface
        public String camItems(int from) {
            JSONArray out = new JSONArray();
            synchronized (camItems) { for (int i = Math.max(0, from); i < camItems.size() && out.length() < 40; i++) out.put(camItems.get(i)); }
            return out.toString();
        }

        // Staged ingest: the scan only lists the photos (name, size, shot time, lock) and the web side asks which ones to read, newest first.
        @JavascriptInterface
        public void camStagedMode(boolean on) { camStaged = on; }

        @JavascriptInterface
        public String camList(int from) {
            JSONArray out = new JSONArray();
            synchronized (camList) { for (int i = Math.max(0, from); i < camList.size() && out.length() < 1000; i++) out.put(camList.get(i)); }
            return out.toString();
        }

        @JavascriptInterface
        public void camAnalyse(String csv) {
            if (!camState.equals("ready")) return;
            final int[] idx = camIdx(csv);
            if (idx.length == 0) return;
            camHalt = false; camSet("scanning", "");
            new Thread(() -> camAnalyseNow(idx)).start();
        }

        @JavascriptInterface
        public void camStop() { camHalt = true; }

        @JavascriptInterface
        public void camImport(String csv) { camImportTo(csv, ""); }

        // Lists the photos of a catalog folder inside the import destination and hands them to the grid.
        @JavascriptInterface
        public void catOpen(String folder, String skipJson) {
            new Thread(() -> catOpenNow(folder == null ? "" : folder, skipJson)).start();
        }

        @JavascriptInterface
        public void camImportTo(String csv, String folder) {
            final String sub = folder == null || folder.trim().isEmpty() ? "" : ftpSafe(folder);
            int[] fin = camIdx(csv);
            new Thread(() -> camImportNow(fin, sub)).start();
        }

        @JavascriptInterface
        public String camDest() { return ftpDisplayDir(); }

        @JavascriptInterface
        public void camClose() {
            if (camState.equals("scanning") || camState.equals("importing") || camState.equals("permission")) return;
            camSet("idle", ""); camReset("");
        }

        @JavascriptInterface
        public void pickFolder() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                    String saved = ftpPrefs().getString(FTP_TREE_URI, "");
                    if (android.os.Build.VERSION.SDK_INT >= 26 && !saved.isEmpty()) intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(saved));
                    startActivityForResult(intent, FTP_FOLDER_REQUEST);
                } catch (Exception e) { folderPicked("", "Impossibile aprire il selettore: " + e.getMessage()); }
            });
        }

        @JavascriptInterface
        public void resetFolder() {
            String old = ftpPrefs().getString(FTP_TREE_URI, "");
            if (ftpPrefs().edit().remove(FTP_TREE_URI).remove(FTP_TREE_DISPLAY).commit()) {
                if (!old.isEmpty()) releaseTree(old);
                folderPicked(ftpDisplayDir(), "");
            } else folderPicked("", "Impossibile ripristinare la cartella");
        }

        @JavascriptInterface
        public String ftpStart(int port, String user, String pass) {
            JSONObject r = new JSONObject();
            try {
                ftpStopNow();
                ftpUser = user == null ? "" : user; ftpPass = pass == null ? "" : pass;
                java.net.ServerSocket ss = new java.net.ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new java.net.InetSocketAddress(port > 0 ? port : 2121));
                ftpServer = ss;
                Thread t = new Thread(() -> {
                    while (!ss.isClosed()) {
                        try { java.net.Socket s = ss.accept(); new Thread(() -> ftpSession(s)).start(); }
                        catch (Exception e) { break; }
                    }
                });
                t.setDaemon(true); t.start();
                runOnUiThread(() -> getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
                String ip = localIp();
                ftpLogAdd("In ascolto su " + ip + ":" + ss.getLocalPort());
                r.put("ok", true); r.put("ip", ip); r.put("port", ss.getLocalPort()); r.put("dir", ftpDisplayDir());
            } catch (Exception e) {
                try { r.put("error", "Impossibile avviare il ricevitore: " + e.getMessage()); } catch (Exception ignored) {}
            }
            return r.toString();
        }

        @JavascriptInterface
        public void ftpStop() { ftpStopNow(); ftpLogAdd("Ricevitore fermato"); }

        @JavascriptInterface
        public String ftpStatus() {
            JSONObject r = new JSONObject();
            try { r.put("running", ftpServer != null && !ftpServer.isClosed()); r.put("ip", localIp()); r.put("dir", ftpDisplayDir()); } catch (Exception ignored) {}
            return r.toString();
        }

        @JavascriptInterface
        public String ftpLogs() {
            synchronized (ftpLog) { JSONArray a = new JSONArray(); for (String s : ftpLog) a.put(s); ftpLog.clear(); return a.toString(); }
        }
    }

    // ---------------- Native FTP receiver (camera → tablet) ----------------
    private volatile java.net.ServerSocket ftpServer;
    private volatile String ftpUser = "", ftpPass = "";
    private final java.util.Set<String> ftpKeep = java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    private final List<String> ftpLog = new ArrayList<>();

    private void ftpLogAdd(String m) { Log.i(TAG, "FTP " + m); synchronized (ftpLog) { ftpLog.add(m); if (ftpLog.size() > 50) ftpLog.remove(0); } }

    private void ftpStopNow() {
        try { if (ftpServer != null) ftpServer.close(); } catch (Exception ignored) {}
        ftpServer = null;
        runOnUiThread(() -> getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
    }

    @Override
    public void onDestroy() { ftpStopNow(); super.onDestroy(); }

    private File ftpDir() {
        File base = getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES);
        File d = new File(base != null ? base : getFilesDir(), "LoMa FTP");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private String localIp() {
        String fallback = "";
        try {
            for (java.net.NetworkInterface ni : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (java.net.InetAddress a : java.util.Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof java.net.Inet4Address) || a.isLoopbackAddress()) continue;
                    String n = ni.getName();
                    if (n.startsWith("wlan") || n.startsWith("ap") || n.startsWith("swlan") || n.startsWith("eth")) return a.getHostAddress();
                    if (fallback.isEmpty()) fallback = a.getHostAddress();
                }
            }
        } catch (Exception ignored) {}
        return fallback.isEmpty() ? "0.0.0.0" : fallback;
    }

    private String ftpMime(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
        String mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    private String numberedName(String name, int number) {
        if (number == 0) return name;
        int dot = name.lastIndexOf('.');
        return (dot > 0 ? name.substring(0, dot) : name) + " (" + number + ")" + (dot > 0 ? name.substring(dot) : "");
    }

    private class FtpDestination {
        Uri uri; File file; String name; boolean saf;
        OutputStream open() throws Exception {
            OutputStream out = uri != null ? getContentResolver().openOutputStream(uri, "w") : new FileOutputStream(file);
            if (out == null) throw new java.io.IOException("Impossibile scrivere nella cartella scelta");
            return out;
        }
        void finish() throws Exception {
            if (uri != null && !saf && android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                if (getContentResolver().update(uri, values, null, null) != 1) throw new java.io.IOException("Salvataggio non completato");
            } else if (file != null) android.media.MediaScannerConnection.scanFile(MainActivity.this,
                new String[]{file.getAbsolutePath()}, new String[]{ftpMime(name)}, null);
        }
        void abort() {
            try {
                if (saf && uri != null) DocumentsContract.deleteDocument(getContentResolver(), uri);
                else if (uri != null) getContentResolver().delete(uri, null, null);
                else if (file != null) file.delete();
            } catch (Exception ignored) {}
        }
    }

    // Reserve the name atomically across concurrent camera sessions; never fall back silently from an inaccessible SD card.
    private FtpDestination ftpDestination(String requested) throws Exception { return ftpDestination(requested, ""); }

    // Finds (or creates) a sub-folder of a SAF folder; returns its document id, or null when missing and not created.
    private String safChildDir(Uri tree, String parentId, String name, boolean create) throws Exception {
        try (Cursor c = getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId),
            new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (c == null) throw new java.io.IOException("Cartella non accessibile: selezionala di nuovo");
            while (c.moveToNext()) if (name.equals(c.getString(1)) && DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) return c.getString(0);
        }
        if (!create) return null;
        Uri made = DocumentsContract.createDocument(getContentResolver(), DocumentsContract.buildDocumentUriUsingTree(tree, parentId), DocumentsContract.Document.MIME_TYPE_DIR, name);
        if (made == null) throw new java.io.IOException("Impossibile creare la cartella del catalogo");
        return DocumentsContract.getDocumentId(made);
    }

    private synchronized FtpDestination ftpDestination(String requested, String sub) throws Exception {
        FtpDestination dest = new FtpDestination();
        String saved = ftpPrefs().getString(FTP_TREE_URI, "");
        java.util.Set<String> names = new java.util.HashSet<>();
        if (!saved.isEmpty()) {
            Uri tree = Uri.parse(saved);
            String id = DocumentsContract.getTreeDocumentId(tree);
            if (!sub.isEmpty()) id = safChildDir(tree, id, sub, true);
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
            try (Cursor c = getContentResolver().query(children, new String[]{DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                if (c == null) throw new java.io.IOException("Cartella non accessibile: selezionala di nuovo");
                while (c.moveToNext()) names.add(c.getString(0));
            }
            int k = 0; do { dest.name = numberedName(requested, k++); } while (names.contains(dest.name));
            dest.saf = true;
            dest.uri = DocumentsContract.createDocument(getContentResolver(), DocumentsContract.buildDocumentUriUsingTree(tree, id), ftpMime(dest.name), dest.name);
            if (dest.uri == null) throw new java.io.IOException("Impossibile creare il file nella cartella scelta");
        } else if (android.os.Build.VERSION.SDK_INT >= 29) {
            // Images collection: Files collection refuses Pictures/ on Android 10+ (only Download/Documents allowed).
            Uri collection = android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            String relative = android.os.Environment.DIRECTORY_PICTURES + "/LoMa FTP/" + (sub.isEmpty() ? "" : sub + "/");
            try (Cursor c = getContentResolver().query(collection, new String[]{android.provider.MediaStore.MediaColumns.DISPLAY_NAME},
                android.provider.MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[]{relative}, null)) {
                if (c == null) throw new java.io.IOException("Impossibile leggere la cartella Immagini");
                while (c.moveToNext()) names.add(c.getString(0));
            }
            int k = 0; do { dest.name = numberedName(requested, k++); } while (names.contains(dest.name));
            android.content.ContentValues values = new android.content.ContentValues();
            values.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, dest.name);
            String mime = ftpMime(dest.name);
            if (!mime.startsWith("image/")) mime = "image/x-" + dest.name.substring(dest.name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
            values.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, relative);
            values.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
            dest.uri = getContentResolver().insert(collection, values);
            if (dest.uri == null) throw new java.io.IOException("Impossibile salvare in Immagini");
        } else {
            File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "LoMa FTP");
            if (!sub.isEmpty()) dir = new File(dir, sub);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("Impossibile creare la cartella Immagini");
            int k = 0;
            do { dest.name = numberedName(requested, k++); dest.file = new File(dir, dest.name); } while (!dest.file.createNewFile());
        }
        return dest;
    }

    private String ftpSafe(String n) {
        String s = n == null ? "" : n.replace('\\\\', '/');
        int i = s.lastIndexOf('/'); if (i >= 0) s = s.substring(i + 1);
        s = s.replaceAll("[<>:\\"|?*\\\\x00-\\\\x1f]", "_").trim();
        return s.isEmpty() ? "foto_" + System.currentTimeMillis() + ".jpg" : s;
    }

    private void ftpSession(java.net.Socket sock) {
        String peer = sock.getInetAddress().getHostAddress();
        ftpLogAdd("Connesso: " + peer);
        java.net.ServerSocket[] pasv = new java.net.ServerSocket[1];
        String[] active = new String[1];
        try (java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(sock.getInputStream(), "UTF-8"));
             OutputStream os = sock.getOutputStream()) {
            FtpReply reply = new FtpReply(os);
            reply.accept("220 LoMa VIEWER FTP pronto");
            boolean authed = false; String given = ""; String cwd = "/"; String renameFrom = null;
            String line;
            while ((line = in.readLine()) != null) {
                int sp = line.indexOf(' ');
                String cmd = (sp < 0 ? line : line.substring(0, sp)).toUpperCase(java.util.Locale.ROOT).trim();
                String arg = sp < 0 ? "" : line.substring(sp + 1);
                if (cmd.equals("USER")) { given = arg; reply.accept("331 Password richiesta"); continue; }
                if (cmd.equals("PASS")) {
                    if (given.equals(ftpUser) && arg.equals(ftpPass)) { authed = true; ftpLogAdd("Accesso: " + given + "@" + peer); reply.accept("230 Accesso eseguito"); }
                    else { ftpLogAdd("Accesso rifiutato: " + given + "@" + peer); reply.accept("530 Utente o password errati"); }
                    continue;
                }
                if (cmd.equals("QUIT")) { reply.accept("221 Ciao"); break; }
                if (cmd.equals("AUTH") || cmd.equals("PBSZ") || cmd.equals("PROT")) { reply.accept("502 TLS non supportato"); continue; }
                if (cmd.equals("FEAT")) { reply.accept("211-Features:\\r\\n EPSV\\r\\n PASV\\r\\n SIZE\\r\\n UTF8\\r\\n211 End"); continue; }
                if (cmd.equals("SYST")) { reply.accept("215 UNIX Type: L8"); continue; }
                if (cmd.equals("NOOP")) { reply.accept("200 OK"); continue; }
                if (!authed) { reply.accept("530 Accesso richiesto"); continue; }
                switch (cmd) {
                    case "OPTS": case "TYPE": case "MODE": case "STRU": case "ALLO": case "SITE": reply.accept("200 OK"); break;
                    case "PWD": case "XPWD": reply.accept("257 \\"" + cwd + "\\""); break;
                    case "CWD": case "XCWD": cwd = arg.startsWith("/") ? arg : (cwd.endsWith("/") ? cwd : cwd + "/") + arg; reply.accept("250 OK"); break;
                    case "CDUP": cwd = "/"; reply.accept("250 OK"); break;
                    case "MKD": case "XMKD": reply.accept("257 \\"" + arg + "\\" creata"); break;
                    case "RMD": case "XRMD": case "REST": reply.accept(cmd.equals("REST") ? "350 OK" : "250 OK"); break;
                    case "ABOR": reply.accept("226 OK"); break;
                    case "PASV": case "EPSV": {
                        if (pasv[0] != null) try { pasv[0].close(); } catch (Exception ignored) {}
                        pasv[0] = new java.net.ServerSocket(0); pasv[0].setSoTimeout(30000); active[0] = null;
                        int p = pasv[0].getLocalPort();
                        if (cmd.equals("EPSV")) reply.accept("229 Entering Extended Passive Mode (|||" + p + "|)");
                        else reply.accept("227 Entering Passive Mode (" + sock.getLocalAddress().getHostAddress().replace('.', ',') + "," + (p >> 8) + "," + (p & 255) + ")");
                        break;
                    }
                    case "PORT": { String[] a = arg.split(","); active[0] = a[0] + "." + a[1] + "." + a[2] + "." + a[3] + ":" + (Integer.parseInt(a[4].trim()) * 256 + Integer.parseInt(a[5].trim())); reply.accept("200 OK"); break; }
                    case "EPRT": { String[] a = arg.split(java.util.regex.Pattern.quote(arg.substring(0, 1))); active[0] = a[2] + ":" + a[3]; reply.accept("200 OK"); break; }
                    case "SIZE": { File f = new File(ftpDir(), ftpSafe(arg)); reply.accept(f.exists() ? "213 " + f.length() : "550 Non trovato"); break; }
                    case "DELE": { new File(ftpDir(), ftpSafe(arg)).delete(); reply.accept("250 OK"); break; }
                    case "RNFR": renameFrom = ftpSafe(arg); reply.accept("350 OK"); break;
                    case "RNTO": { if (renameFrom != null) new File(ftpDir(), renameFrom).renameTo(new File(ftpDir(), ftpSafe(arg))); reply.accept("250 OK"); break; }
                    case "LIST": case "NLST": case "MLSD": {
                        java.net.Socket d = ftpData(pasv, active);
                        if (d == null) { reply.accept("425 Connessione dati non aperta"); break; }
                        reply.accept("150 Elenco");
                        StringBuilder sb = new StringBuilder();
                        File[] fl = ftpDir().listFiles();
                        if (fl != null) for (File f : fl) if (f.isFile()) sb.append(cmd.equals("NLST") ? f.getName() : cmd.equals("MLSD") ? "type=file;size=" + f.length() + "; " + f.getName() : "-rw-r--r-- 1 loma loma " + f.length() + " Jan 01 00:00 " + f.getName()).append("\\r\\n");
                        try (OutputStream dos = d.getOutputStream()) { dos.write(sb.toString().getBytes("UTF-8")); }
                        d.close(); reply.accept("226 Fatto"); break;
                    }
                    case "RETR": {
                        File f = new File(ftpDir(), ftpSafe(arg));
                        if (!f.exists()) { reply.accept("550 Non trovato"); break; }
                        java.net.Socket d = ftpData(pasv, active);
                        if (d == null) { reply.accept("425 Connessione dati non aperta"); break; }
                        reply.accept("150 Invio");
                        try (InputStream fi = new java.io.FileInputStream(f); OutputStream dos = d.getOutputStream()) { byte[] b = new byte[1 << 16]; int n; while ((n = fi.read(b)) > 0) dos.write(b, 0, n); }
                        d.close(); reply.accept("226 Fatto"); break;
                    }
                    case "STOR": case "APPE": case "STOU": {
                        java.net.Socket d = ftpData(pasv, active);
                        if (d == null) { reply.accept("425 Connessione dati non aperta"); break; }
                        FtpDestination dest = null;
                        File temp = null;
                        long total = 0;
                        try {
                            dest = ftpDestination(ftpSafe(arg));
                            temp = File.createTempFile("ftp_", ".tmp", cacheDir());
                            try (InputStream dis = d.getInputStream(); OutputStream fo = dest.open(); OutputStream cachedOut = new FileOutputStream(temp)) {
                                reply.accept("150 Ricezione");
                                byte[] b = new byte[1 << 16]; int n;
                                while ((n = dis.read(b)) > 0) { fo.write(b, 0, n); cachedOut.write(b, 0, n); total += n; }
                            }
                            dest.finish();
                            reply.accept("226 Ricevuto");
                            ftpLogAdd("Ricevuto: " + dest.name + " → " + ftpDisplayDir());
                            ftpDeliver(temp, total, dest.name);
                        } catch (Exception e) {
                            if (dest != null) dest.abort();
                            if (temp != null) temp.delete();
                            ftpLogAdd("Salvataggio fallito: " + e.getMessage());
                            reply.accept("451 Salvataggio fallito: " + e.getMessage());
                        } finally { d.close(); }
                        break;
                    }
                    default: reply.accept("502 Comando non supportato");
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "FTP sessione", e);
        } finally {
            try { if (pasv[0] != null) pasv[0].close(); } catch (Exception ignored) {}
            try { sock.close(); } catch (Exception ignored) {}
            ftpLogAdd("Disconnesso: " + peer);
        }
    }

    private static class FtpReply {
        private final OutputStream os;
        FtpReply(OutputStream os) { this.os = os; }
        void accept(String s) { try { os.write((s + "\\r\\n").getBytes("UTF-8")); os.flush(); } catch (Exception ignored) {} }
    }

    private java.net.Socket ftpData(java.net.ServerSocket[] pasv, String[] active) {
        try {
            if (active[0] != null) { String a = active[0]; active[0] = null; int c = a.lastIndexOf(':'); return new java.net.Socket(a.substring(0, c), Integer.parseInt(a.substring(c + 1))); }
            if (pasv[0] != null) { java.net.ServerSocket s = pasv[0]; pasv[0] = null; java.net.Socket d = s.accept(); s.close(); return d; }
        } catch (Exception e) { Log.e(TAG, "FTP dati", e); }
        return null;
    }

    // Hands a received photo to the web grid through the same push/poll channel used for shared files.
    private void ftpDeliver(File f, long size, String displayName) {
        try {
            String id = "ftp" + (++seq);
            String n = displayName.toLowerCase(java.util.Locale.ROOT);
            String mime = n.endsWith(".jpg") || n.endsWith(".jpeg") ? "image/jpeg" : n.endsWith(".png") ? "image/png" : n.endsWith(".heic") ? "image/heic" : "";
            JSONObject o = new JSONObject();
            o.put("id", id); o.put("name", displayName); o.put("type", mime); o.put("size", size); o.put("path", f.getAbsolutePath()); o.put("ftp", true);
            synchronized (cached) { cached.put(id, f); }
            synchronized (readyFiles) { readyFiles.add(o); }
            pushToJs();
        } catch (Exception e) { Log.e(TAG, "FTP consegna", e); }
    }

    // ---------------- Selective import: camera via USB (PTP, android.mtp) or memory card (SAF) ----------------
    private static final int CARD_REQUEST = 4702;
    private static final String CAM_PERM = "com.loma.viewer.USB_PERMISSION";
    private static final String CARD_TREE = "loma_card_tree_uri";
    private static final java.util.regex.Pattern CAM_IMG = java.util.regex.Pattern.compile("(?i).+\\\\.(jpe?g|png|heic|heif|tiff?|cr2|cr3|nef|nrw|arw|dng|orf|rw2|raf|pef|srw)$");
    private final List<JSONObject> camItems = new ArrayList<>(); // photos already read (stars block, thumbnail)
    private final List<JSONObject> camList = new ArrayList<>(); // every photo found: name, size, shot time, lock; no file bytes read
    private final List<Object> camRefs = new ArrayList<>(); // parallel to camList: Integer (PTP handle) or Uri (card document)
    private volatile boolean camStaged = false, camHalt = false, camListing = false;
    private volatile String camState = "idle", camError = "", camSource = "";
    private volatile int camDone = 0, camTotal = 0;
    private volatile android.mtp.MtpDevice camMtp;
    private final List<String> camSlots = new ArrayList<>(); // USB camera storage labels (Scheda 1, Scheda 2…)

    private void camSet(String s, String e) { camState = s; camError = e == null ? "" : e; }
    private void camReset(String source) {
        synchronized (camItems) { camItems.clear(); }
        synchronized (camList) { camList.clear(); camRefs.clear(); }
        synchronized (camSlots) { camSlots.clear(); }
        camDone = 0; camTotal = 0; camSource = source; camHalt = false; camListing = false;
    }
    private void camCloseMtp() { try { if (camMtp != null) camMtp.close(); } catch (Exception ignored) {} camMtp = null; }
    private void camAdd(JSONObject o, Object ref) {
        synchronized (camList) { try { o.put("i", camList.size()); } catch (Exception ignored) {} camList.add(o); camRefs.add(ref); }
    }
    private static int[] camIdx(String csv) {
        String[] p = csv == null ? new String[0] : csv.split(",");
        int[] idx = new int[p.length]; int n = 0;
        for (String s : p) try { idx[n++] = Integer.parseInt(s.trim()); } catch (Exception ignored) {}
        return java.util.Arrays.copyOf(idx, n);
    }
    // Listing finished: staged mode waits for the web side to ask for photos, the old mode reads the whole card.
    private void camListed() {
        camListing = false;
        if (camStaged) { camDone = 0; camTotal = 0; camSet("ready", ""); return; }
        int n; synchronized (camList) { n = camList.size(); }
        int[] all = new int[n]; for (int i = 0; i < n; i++) all[i] = i;
        camAnalyseNow(all);
    }
    // Reads stars block and thumbnail of the requested photos, in the order asked; camStop() ends it after the current photo.
    private void camAnalyseNow(int[] idx) {
        camSet("scanning", ""); camDone = 0; camTotal = idx.length;
        try {
            for (int k : idx) {
                if (camHalt) break;
                JSONObject base; Object ref;
                synchronized (camList) { if (k < 0 || k >= camList.size()) { camDone++; continue; } base = camList.get(k); ref = camRefs.get(k); }
                JSONObject o = new JSONObject(base.toString());
                if (ref instanceof Integer) camReadUsb(o, (Integer) ref); else camReadCard(o, (Uri) ref);
                synchronized (camItems) { camItems.add(o); }
                camDone++;
            }
            camSet("ready", "");
        } catch (Exception e) { Log.e(TAG, "camAnalyse", e); camSet("ready", "Lettura interrotta: " + e.getMessage()); }
    }
    private void camReadUsb(JSONObject o, int h) {
        android.mtp.MtpDevice m = camMtp;
        if (m == null) return;
        long size = o.optLong("size");
        try {
            byte[] head = new byte[(int) Math.min(size, 131072)];
            long n = m.getPartialObject(h, 0, head.length, head);
            if (n > 0) {
                o.put("head", Base64.encodeToString(head, 0, (int) n, Base64.NO_WRAP));
                byte[] x = camXmpBeyond(head, (int) n, size, (off, buf, len) -> (int) m.getPartialObject(h, off, len, buf));
                if (x != null) o.put("head2", Base64.encodeToString(x, Base64.NO_WRAP));
            }
        } catch (Exception ignored) {}
        try { byte[] t = m.getThumbnail(h); if (t != null && t.length > 0) o.put("thumb", Base64.encodeToString(t, Base64.NO_WRAP)); } catch (Exception ignored) {}
    }
    private void camReadCard(JSONObject o, Uri u) {
        android.content.ContentResolver cr = getContentResolver();
        long size = o.optLong("size");
        String name = o.optString("name");
        try (InputStream in = cr.openInputStream(u)) {
            if (in != null) {
                byte[] head = new byte[(int) Math.min(size > 0 ? size : 262144, 262144)];
                int off = 0, n;
                while (off < head.length && (n = in.read(head, off, head.length - off)) > 0) off += n;
                if (off > 0) {
                    o.put("head", Base64.encodeToString(head, 0, off, Base64.NO_WRAP));
                    try (android.os.ParcelFileDescriptor pfd = cr.openFileDescriptor(u, "r"); java.io.FileInputStream fi = new java.io.FileInputStream(pfd.getFileDescriptor())) {
                        final java.nio.channels.FileChannel ch = fi.getChannel();
                        byte[] x = camXmpBeyond(head, off, size, (at, buf, len) -> {
                            java.nio.ByteBuffer bb = java.nio.ByteBuffer.wrap(buf, 0, len);
                            int got = 0, r;
                            while (got < len && (r = ch.read(bb, at + got)) > 0) got += r;
                            return got;
                        });
                        if (x != null) o.put("head2", Base64.encodeToString(x, Base64.NO_WRAP));
                    } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {}
        if (name.toLowerCase(java.util.Locale.ROOT).matches(".+\\\\.(jpe?g|png|heic|heif)$")) {
            try {
                android.graphics.Bitmap b = DocumentsContract.getDocumentThumbnail(cr, u, new android.graphics.Point(320, 320), null);
                if (b != null) { java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, bo); o.put("thumb", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP)); }
            } catch (Exception ignored) {}
        }
    }

    private interface CamRead { int at(long off, byte[] buf, int len) throws Exception; }
    private static long camU32(byte[] b, int o, boolean le) {
        long a = b[o] & 0xff, c = b[o + 1] & 0xff, d = b[o + 2] & 0xff, e = b[o + 3] & 0xff;
        return le ? (a | c << 8 | d << 16 | e << 24) : (a << 24 | c << 16 | d << 8 | e);
    }
    private static int camU16(byte[] b, int o, boolean le) {
        int a = b[o] & 0xff, c = b[o + 1] & 0xff;
        return le ? (a | c << 8) : (a << 8 | c);
    }
    /** Stars live in the XMP block, which can sit beyond the first bytes read: CR2/TIFF IFD0 pointer 0x02bc, CR3 top-level XMP uuid box after moov. Returns that block, or null when the head already holds it. */
    private byte[] camXmpBeyond(byte[] h, int n, long size, CamRead rd) {
        try {
            if (n < 16) return null;
            long off = -1, len = 0;
            if ((h[0] == 0x49 && h[1] == 0x49) || (h[0] == 0x4d && h[1] == 0x4d)) {
                boolean le = h[0] == 0x49;
                long ifd = camU32(h, 4, le);
                if (ifd < 8 || ifd + 2 > n) return null;
                int cnt = camU16(h, (int) ifd, le);
                for (int i = 0; i < cnt; i++) {
                    int e = (int) ifd + 2 + i * 12;
                    if (e + 12 > n) break;
                    if (camU16(h, e, le) == 0x02bc) { len = camU32(h, e + 4, le); off = camU32(h, e + 8, le); break; }
                }
            } else if (h[4] == 'f' && h[5] == 't' && h[6] == 'y' && h[7] == 'p') {
                long p = 0;
                byte[] bh = new byte[32];
                for (int guard = 0; guard < 16 && p + 32 <= size; guard++) {
                    if (p + 32 <= n) System.arraycopy(h, (int) p, bh, 0, 32);
                    else if (rd.at(p, bh, 32) < 32) break;
                    long bs = camU32(bh, 0, false);
                    int hdr = 8;
                    if (bs == 1) { bs = (camU32(bh, 8, false) << 32) | camU32(bh, 12, false); hdr = 16; }
                    if (bs < 8) break;
                    boolean uuid = bh[4] == 'u' && bh[5] == 'u' && bh[6] == 'i' && bh[7] == 'd';
                    // Adobe XMP uuid be7acfcb-97a9-42e8-9c71-999491e3afac
                    if (uuid && (bh[hdr] & 0xff) == 0xbe && (bh[hdr + 1] & 0xff) == 0x7a && (bh[hdr + 2] & 0xff) == 0xcf && (bh[hdr + 3] & 0xff) == 0xcb) { off = p; len = bs; break; }
                    if (bh[4] == 'm' && bh[5] == 'd' && bh[6] == 'a' && bh[7] == 't') break;
                    p += bs;
                }
            }
            if (off < 0 || len <= 0 || off >= size) return null;
            len = Math.min(Math.min(len, 262144), size - off);
            if (off + len <= n) return null;
            byte[] x = new byte[(int) len];
            int got = rd.at(off, x, x.length);
            if (got <= 0) return null;
            return got == x.length ? x : java.util.Arrays.copyOf(x, got);
        } catch (Exception e) { return null; }
    }

    private android.hardware.usb.UsbDevice camFind() {
        android.hardware.usb.UsbManager um = (android.hardware.usb.UsbManager) getSystemService(USB_SERVICE);
        if (um == null) return null;
        for (android.hardware.usb.UsbDevice d : um.getDeviceList().values())
            for (int i = 0; i < d.getInterfaceCount(); i++) if (d.getInterface(i).getInterfaceClass() == 6) return d;
        return null;
    }

    private void camStartUsb(android.hardware.usb.UsbDevice d) {
        android.hardware.usb.UsbManager um = (android.hardware.usb.UsbManager) getSystemService(USB_SERVICE);
        camReset(d.getProductName() != null ? d.getProductName() : "Fotocamera USB");
        if (um.hasPermission(d)) { camSet("scanning", ""); new Thread(() -> camScanUsb(d)).start(); return; }
        camSet("permission", "");
        android.content.BroadcastReceiver r = new android.content.BroadcastReceiver() {
            @Override public void onReceive(android.content.Context c, Intent i) {
                try { unregisterReceiver(this); } catch (Exception ignored) {}
                if (i.getBooleanExtra(android.hardware.usb.UsbManager.EXTRA_PERMISSION_GRANTED, false)) { camSet("scanning", ""); new Thread(() -> camScanUsb(d)).start(); }
                else camSet("error", "Accesso alla fotocamera negato: riprova e tocca Consenti");
            }
        };
        android.content.IntentFilter f = new android.content.IntentFilter(CAM_PERM);
        if (android.os.Build.VERSION.SDK_INT >= 33) registerReceiver(r, f, android.content.Context.RECEIVER_NOT_EXPORTED); else registerReceiver(r, f);
        Intent pi = new Intent(CAM_PERM).setPackage(getPackageName());
        int fl = android.os.Build.VERSION.SDK_INT >= 31 ? android.app.PendingIntent.FLAG_MUTABLE : 0;
        um.requestPermission(d, android.app.PendingIntent.getBroadcast(this, 0, pi, fl));
    }

    private void camScanUsb(android.hardware.usb.UsbDevice d) {
        try {
            camCloseMtp();
            android.hardware.usb.UsbManager um = (android.hardware.usb.UsbManager) getSystemService(USB_SERVICE);
            android.hardware.usb.UsbDeviceConnection conn = um.openDevice(d);
            if (conn == null) throw new java.io.IOException("Impossibile aprire la fotocamera USB");
            android.mtp.MtpDevice m = new android.mtp.MtpDevice(d);
            if (!m.open(conn)) { conn.close(); throw new java.io.IOException("Fotocamera occupata da un'altra app (es. Camera Connect o File): chiudila e riprova"); }
            camMtp = m; camListing = true;
            android.mtp.MtpDeviceInfo info = m.getDeviceInfo();
            if (info != null) camSource = (info.getManufacturer() + " " + info.getModel()).trim();
            java.util.ArrayDeque<int[]> q = new java.util.ArrayDeque<>(); // {storage, parent, slot}
            java.util.HashSet<Integer> seen = new java.util.HashSet<>();
            int[] st = m.getStorageIds();
            if (st != null) for (int k = 0; k < st.length; k++) {
                String lab = "Scheda " + (k + 1);
                try { android.mtp.MtpStorageInfo si = m.getStorageInfo(st[k]); if (si != null && si.getDescription() != null && !si.getDescription().trim().isEmpty()) lab += " (" + si.getDescription().trim() + ")"; } catch (Exception ignored) {}
                synchronized (camSlots) { camSlots.add(lab); }
                q.add(new int[] { st[k], 0, k + 1 });
            }
            while (!q.isEmpty()) {
                int[] cur = q.poll();
                int[] hs = m.getObjectHandles(cur[0], 0, cur[1]);
                if (hs == null) continue;
                camTotal += hs.length;
                for (int h : hs) {
                    if (!seen.add(h)) { camDone++; continue; }
                    android.mtp.MtpObjectInfo oi = m.getObjectInfo(h);
                    camDone++;
                    if (oi == null) continue;
                    if (oi.getFormat() == 0x3001) { q.add(new int[] { cur[0], h, cur[2] }); continue; }
                    String name = oi.getName();
                    if (name == null || !CAM_IMG.matcher(name).matches()) continue;
                    long size = oi.getCompressedSizeLong();
                    JSONObject o = new JSONObject();
                    o.put("name", name); o.put("size", size);
                    o.put("locked", oi.getProtectionStatus() != 0); o.put("slot", cur[2]);
                    // Shot time as the camera recorded it: the only value that stays the same across cards and numbering resets.
                    long when = oi.getDateCreated(); if (when <= 0) when = oi.getDateModified();
                    o.put("t", when);
                    camAdd(o, Integer.valueOf(h));
                }
            }
            camListed();
        } catch (Exception e) { Log.e(TAG, "camScanUsb", e); camSet("error", "Lettura fotocamera fallita: " + e.getMessage()); }
    }

    private void camScanCard(Uri tree) {
        try {
            camReset(folderDisplay(tree));
            camSet("scanning", ""); camListing = true;
            android.content.ContentResolver cr = getContentResolver();
            java.util.ArrayDeque<String> q = new java.util.ArrayDeque<>();
            q.add(DocumentsContract.getTreeDocumentId(tree));
            String[] cols = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_FLAGS, DocumentsContract.Document.COLUMN_LAST_MODIFIED };
            while (!q.isEmpty()) {
                String pid = q.poll();
                try (Cursor c = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, pid), cols, null, null, null)) {
                    if (c == null) continue;
                    camTotal += c.getCount();
                    while (c.moveToNext()) {
                        camDone++;
                        String did = c.getString(0), name = c.getString(1), mime = c.getString(2);
                        if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) { if (name != null && !name.startsWith(".")) q.add(did); continue; }
                        if (name == null || !CAM_IMG.matcher(name).matches()) continue;
                        Uri u = DocumentsContract.buildDocumentUriUsingTree(tree, did);
                        long size = c.isNull(3) ? 0 : c.getLong(3);
                        int flags = c.isNull(4) ? 0 : c.getInt(4);
                        JSONObject o = new JSONObject();
                        o.put("name", name); o.put("size", size);
                        // Camera "protect" sets the DCF read-only attribute: the provider then omits FLAG_SUPPORTS_WRITE.
                        o.put("locked", (flags & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) == 0);
                        o.put("t", c.isNull(5) ? 0 : c.getLong(5));
                        camAdd(o, u);
                    }
                }
            }
            camListed();
        } catch (Exception e) { Log.e(TAG, "camScanCard", e); camSet("error", "Lettura scheda fallita: " + e.getMessage()); }
    }

    // Copies the chosen photos to the receiver destination (same folder as FTP) and hands them to the grid.
    private final java.util.HashMap<String, Uri> catUris = new java.util.HashMap<>(); // catalog photos read in place

    private void catResult(int count, String error) {
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(
            "window.__lomaOnCatalog && window.__lomaOnCatalog(" + count + "," + JSONObject.quote(error) + ")", null));
    }

    private void catAdd(List<JSONObject> out, String name, long size, Uri u) throws Exception {
        if (size <= 0) try (android.os.ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(u, "r")) { if (pfd != null) size = pfd.getStatSize(); } catch (Exception ignored) {}
        if (size <= 0) return;
        String id = "cat" + (++seq);
        JSONObject o = new JSONObject();
        o.put("id", id); o.put("name", name); o.put("type", ftpMime(name)); o.put("size", size); o.put("cat", true);
        synchronized (catUris) { catUris.put(id, u); }
        out.add(o);
    }

    private void catOpenNow(String folder, String skipJson) {
        try {
            java.util.Set<String> skip = new java.util.HashSet<>();
            try { JSONArray a = new JSONArray(skipJson == null || skipJson.isEmpty() ? "[]" : skipJson); for (int i = 0; i < a.length(); i++) skip.add(a.getString(i)); } catch (Exception ignored) {}
            String sub = folder.trim().isEmpty() ? "" : ftpSafe(folder);
            List<JSONObject> found = new ArrayList<>();
            android.content.ContentResolver cr = getContentResolver();
            String saved = ftpPrefs().getString(FTP_TREE_URI, "");
            if (!saved.isEmpty()) {
                Uri tree = Uri.parse(saved);
                String id = DocumentsContract.getTreeDocumentId(tree);
                if (!sub.isEmpty()) id = safChildDir(tree, id, sub, false);
                if (id != null) try (Cursor c = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE}, null, null, null)) {
                    if (c == null) throw new java.io.IOException("cartella non accessibile, selezionala di nuovo");
                    while (c.moveToNext()) {
                        String name = c.getString(1);
                        if (name == null || DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)) || !CAM_IMG.matcher(name).matches() || skip.contains(name)) continue;
                        catAdd(found, name, c.isNull(3) ? 0 : c.getLong(3), DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)));
                    }
                }
            } else if (android.os.Build.VERSION.SDK_INT >= 29) {
                Uri collection = android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                String relative = android.os.Environment.DIRECTORY_PICTURES + "/LoMa FTP/" + (sub.isEmpty() ? "" : sub + "/");
                try (Cursor c = cr.query(collection, new String[]{android.provider.MediaStore.MediaColumns._ID, android.provider.MediaStore.MediaColumns.DISPLAY_NAME,
                    android.provider.MediaStore.MediaColumns.SIZE}, android.provider.MediaStore.MediaColumns.RELATIVE_PATH + "=?", new String[]{relative}, null)) {
                    if (c == null) throw new java.io.IOException("impossibile leggere la cartella Immagini");
                    while (c.moveToNext()) {
                        String name = c.getString(1);
                        if (name == null || !CAM_IMG.matcher(name).matches() || skip.contains(name)) continue;
                        catAdd(found, name, c.isNull(2) ? 0 : c.getLong(2), android.content.ContentUris.withAppendedId(collection, c.getLong(0)));
                    }
                }
            } else {
                File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "LoMa FTP");
                if (!sub.isEmpty()) dir = new File(dir, sub);
                File[] list = dir.listFiles();
                if (list != null) for (File f : list) if (f.isFile() && CAM_IMG.matcher(f.getName()).matches() && !skip.contains(f.getName())) catAdd(found, f.getName(), f.length(), Uri.fromFile(f));
            }
            java.util.Collections.sort(found, (a, b) -> a.optString("name").compareTo(b.optString("name")));
            if (!found.isEmpty()) { synchronized (readyFiles) { readyFiles.addAll(found); } pushToJs(); }
            catResult(found.size(), "");
        } catch (Exception e) { Log.e(TAG, "catOpen", e); catResult(0, "Catalogo non leggibile: " + e.getMessage()); }
    }

    private void camImportNow(int[] idx, String sub) {
        camSet("importing", ""); camDone = 0; camTotal = idx.length;
        int ok = 0; String lastErr = "";
        for (int k : idx) {
            JSONObject it; Object ref;
            synchronized (camList) { if (k < 0 || k >= camList.size()) { camDone++; continue; } it = camList.get(k); ref = camRefs.get(k); }
            FtpDestination dest = null; File temp = null;
            try {
                String name = it.getString("name");
                temp = File.createTempFile("cam_", ".tmp", cacheDir());
                if (ref instanceof Integer) {
                    android.mtp.MtpDevice m = camMtp;
                    if (m == null || !m.importFile((Integer) ref, temp.getAbsolutePath())) throw new java.io.IOException("trasferimento USB interrotto");
                } else {
                    try (InputStream in = getContentResolver().openInputStream((Uri) ref); OutputStream os = new FileOutputStream(temp)) {
                        if (in == null) throw new java.io.IOException("file non leggibile");
                        byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) os.write(b, 0, n);
                    }
                }
                dest = ftpDestination(ftpSafe(name), sub);
                try (InputStream in = new java.io.FileInputStream(temp); OutputStream os = dest.open()) {
                    byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) os.write(b, 0, n);
                }
                dest.finish();
                String id = "cam" + (++seq);
                JSONObject o = new JSONObject();
                o.put("id", id); o.put("name", dest.name); o.put("orig", name); o.put("type", ftpMime(dest.name)); o.put("size", temp.length());
                o.put("path", temp.getAbsolutePath()); o.put("cam", true); o.put("locked", it.optBoolean("locked"));
                synchronized (cached) { cached.put(id, temp); }
                synchronized (readyFiles) { readyFiles.add(o); }
                ok++;
            } catch (Exception e) {
                Log.e(TAG, "camImport", e);
                if (dest != null) dest.abort();
                if (temp != null) temp.delete();
                lastErr = e.getMessage();
            }
            camDone++;
        }
        pushToJs();
        if (ok == idx.length) camSet("imported", "");
        else camSet("ready", (idx.length - ok) + " foto non importate: " + lastErr);
    }
}
`);
const fp = path.join(main, "res", "xml", "file_paths.xml");
fs.mkdirSync(path.dirname(fp), { recursive: true });
let fpx = fs.existsSync(fp) ? fs.readFileSync(fp, "utf8") : '<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n</paths>\n';
if (!fpx.includes('name="loma_share"')) fpx = fpx.replace("</paths>", '    <cache-path name="loma_share" path="share_out/" />\n</paths>');
fs.writeFileSync(fp, fpx);
const mf = path.join(main, "AndroidManifest.xml");
let xml = fs.readFileSync(mf, "utf8");
if (/launchMode="[^"]*"/.test(xml)) xml = xml.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
else xml = xml.replace(/(<activity\b)/, '$1 android:launchMode="singleTask"');
if (!xml.includes(".fileprovider")) xml = xml.replace("</application>", `        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths" />
        </provider>
    </application>`);
fs.writeFileSync(mf, xml);
console.log("MainActivity con ponte immagini Android scritta");
