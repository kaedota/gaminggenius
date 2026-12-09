package my.gaminggenius.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.browser.customtabs.CustomTabsIntent;

/** Browser-backed beta: no WebView, token bridge, new database, or payment callback interception. */
public final class MainActivity extends Activity {
    private TextView status;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(android.view.Gravity.CENTER);
        layout.setBackgroundColor(Color.rgb(9,10,13));
        layout.setPadding(28,28,28,28);
        layout.setOnApplyWindowInsetsListener((v,insets)-> {
            v.setPadding(28+insets.getSystemWindowInsetLeft(),28+insets.getSystemWindowInsetTop(),28+insets.getSystemWindowInsetRight(),28+insets.getSystemWindowInsetBottom());return insets;
        });
        ImageView logo = new ImageView(this);logo.setImageResource(my.gaminggenius.app.R.drawable.gg_logo);logo.setContentDescription("Gaming Genius");
        layout.addView(logo,new LinearLayout.LayoutParams(220,220));
        TextView title = new TextView(this);title.setText("GAMING GENIUS\n0.1.0 · Internal Beta");title.setTextColor(Color.WHITE);title.setTextSize(23);title.setGravity(17);layout.addView(title);
        status = new TextView(this);status.setTextColor(Color.WHITE);status.setTextSize(16);status.setPadding(0,24,0,24);status.setText("Uses your existing GG website account. Close the browser tab to return here. No app-specific account or balance is created.");layout.addView(status);
        Button open = new Button(this);open.setText("OPEN GAMING GENIUS");open.setMinHeight(56);open.setOnClickListener(v->openWebsite());layout.addView(open);
        Button exit = new Button(this);exit.setText("CLOSE APP");exit.setOnClickListener(v->finish());layout.addView(exit);
        setContentView(layout);
    }
    private void openWebsite() {
        ConnectivityManager manager = (ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        NetworkCapabilities network = manager.getNetworkCapabilities(manager.getActiveNetwork());
        if(network==null || !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
            status.setText("You’re offline. Reconnect and try again. Payment or booking success cannot be confirmed offline.");return;
        }
        // Same HTTPS origin, original account/session storage and server-verified transactions.
        Uri url = Uri.parse("https://gaminggenius.my/index.html?source=android-beta&app_version=0.1.0");
        try {
            CustomTabsIntent tab = new CustomTabsIntent.Builder().setShowTitle(true).setUrlBarHidingEnabled(true).build();
            tab.launchUrl(this,url);
        } catch(ActivityNotFoundException noCustomTabBrowser) {
            try {startActivity(new Intent(Intent.ACTION_VIEW,url));}
            catch(ActivityNotFoundException noBrowser) {status.setText("Install or enable a trusted HTTPS browser such as Chrome, then try again.");}
        }
    }
}
