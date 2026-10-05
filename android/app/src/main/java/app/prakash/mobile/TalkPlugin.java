package app.prakash.mobile;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TalkService")
public class TalkPlugin extends Plugin {
    @PluginMethod public void start(PluginCall call) {
        try { getContext().startForegroundService(new Intent(getContext(), TalkService.class)); call.resolve(); }
        catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
    @PluginMethod public void stop(PluginCall call) {
        try { getContext().stopService(new Intent(getContext(), TalkService.class)); } catch (Exception e) {}
        call.resolve();
    }
}
