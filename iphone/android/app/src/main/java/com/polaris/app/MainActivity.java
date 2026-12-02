package com.polaris.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.polaris.mediacontrols.PolarisMediaControls;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    // must be registered before the bridge is created in super.onCreate
    registerPlugin(PolarisMediaControls.class);
    super.onCreate(savedInstanceState);
    // Capacitor's bridge enables these by default; set them explicitly so a
    // misconfigured WebView can never silently blank the app
    WebView webView = getBridge().getWebView();
    webView.getSettings().setJavaScriptEnabled(true);
    webView.getSettings().setDomStorageEnabled(true);
  }
}
