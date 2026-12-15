package com.personalresourcehub.prh;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RecoveryLink")
public class RecoveryLink extends Plugin {
    private String pendingUrl;

    @Override
    public void load() {
        pendingUrl = recoveryUrl(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        String url = recoveryUrl(intent);
        if (url != null) {
            JSObject event = new JSObject();
            event.put("url", url);
            notifyListeners("recoveryUrl", event, true);
        }
    }

    @PluginMethod
    public void takeLaunchUrl(PluginCall call) {
        JSObject result = new JSObject();
        result.put("url", pendingUrl);
        pendingUrl = null;
        call.resolve(result);
    }

    private String recoveryUrl(Intent intent) {
        Uri uri = intent == null ? null : intent.getData();
        if (uri == null || !"com.personalresourcehub.prh".equals(uri.getScheme())
            || !"auth".equals(uri.getAuthority()) || !"/recovery".equals(uri.getPath())) {
            return null;
        }
        return uri.toString();
    }
}
