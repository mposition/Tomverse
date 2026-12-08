package app.tomverse.shell;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.ClipboardManager;
import android.net.Uri;
import android.util.Base64;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import app.tomverse.mobileauth.MobileFilesPlugin;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.IOException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class ImageClipboardTest {
    private static final String PNG = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAYAAABr5z2BAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAlSURBVDhPY0iZ+vY/JXgQG/D/OgNWjK5u1AA8BhCLh7wBb/8DACfhKf9NDgRhAAAAAElFTkSuQmCC";

    @Test public void copiesAnImageUriWithItsOriginalBytes() throws Exception {
        try (var scenario = ActivityScenario.launch(MainActivity.class)) {
            var focused = new CountDownLatch(1);
            scenario.onActivity(activity -> {
                if (activity.hasWindowFocus()) focused.countDown();
                else activity.getWindow().getDecorView().getViewTreeObserver()
                        .addOnWindowFocusChangeListener(hasFocus -> { if (hasFocus) focused.countDown(); });
            });
            assertTrue("Activity must have focus for clipboard access", focused.await(10, TimeUnit.SECONDS));

            var finished = new CountDownLatch(1);
            var result = new AtomicReference<String>();
            scenario.onActivity(activity -> {
                var plugin = (MobileFilesPlugin) activity.getBridge().getPlugin("MobileFiles").getInstance();
                var options = new JSObject().put("mediaType", "image/png").put("data", PNG);
                plugin.copyImage(new PluginCall(null, "MobileFiles", "clipboard-test", "copyImage", options) {
                    @Override public void resolve() { result.set("copied"); finished.countDown(); }
                    @Override public void reject(String message, String code) {
                        result.set(code);
                        finished.countDown();
                    }
                });
            });
            assertTrue(finished.await(10, TimeUnit.SECONDS));
            assertEquals("copied", result.get());

            scenario.onActivity(activity -> {
                var clipboard = activity.getSystemService(ClipboardManager.class);
                var clip = clipboard.getPrimaryClip();
                assertNotNull(clip);
                assertTrue(clip.getDescription().hasMimeType("image/png"));
                Uri image = clip.getItemAt(0).getUri();
                assertNotNull(image);
                assertEquals("content", image.getScheme());
                try (var input = activity.getContentResolver().openInputStream(image)) {
                    assertNotNull(input);
                    assertArrayEquals(Base64.decode(PNG, Base64.NO_WRAP), input.readAllBytes());
                } catch (IOException error) {
                    throw new AssertionError(error);
                } finally {
                    clipboard.clearPrimaryClip();
                }
            });
        }
    }
}
