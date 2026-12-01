package com.polaris.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // Capacitor's bridge enables these by default; set them explicitly so a
    // misconfigured WebView can never silently blank the app
    WebView webView = getBridge().getWebView();
    webView.getSettings().setJavaScriptEnabled(true);
    webView.getSettings().setDomStorageEnabled(true);
  }
}
