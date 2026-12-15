package com.personalresourcehub.prh;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(RecoveryLink.class);
        super.onCreate(state);
    }
}
