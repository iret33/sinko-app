// Android: the widgets' buttons open the app with a sinko:// link.
//
// expo-widgets draws Android widgets with Jetpack Glance, where a tap on a Button goes to the widget's provider (a broadcast with the
// Button's `target`) and nowhere else: there is no link. Sinko's widgets give each Button a sinko:// link as its target
// (src/widgets/layouts.android.tsx), and this plugin writes the providers so that such a tap opens the app with that link, which
// app/+native-intent.tsx then takes. Anything else goes to expo-widgets as before.
//
// expo-widgets writes its providers (<name>Provider.kt) in a dangerous mod; this one writes over them, so it must run after it: a mod added
// earlier runs later, so this plugin comes BEFORE expo-widgets in app.json's plugins. The two names below are expo-widgets' own
// (WidgetInteractionAction.kt, WIDGET_INTERACTION_ACTION and WIDGET_INTERACTION_TARGET_EXTRA); check them when expo-widgets changes.
const { AndroidConfig, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const ACTION = 'expo.modules.widgets.ACTION_WIDGET_INTERACTION';
const TARGET = 'expo.modules.widgets.extra.TARGET';

function linksKt(pkg) {
  return `package ${pkg}

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

// Written by plugins/with-widget-links.js. A widget's Button whose target is a sinko:// link opens the app with that link.
internal object SinkoWidgetLinks {
  fun open(context: Context, intent: Intent): Boolean {
    if (intent.action != "${ACTION}") return false
    val target = intent.getStringExtra("${TARGET}") ?: return false
    if (!target.startsWith("sinko://")) return false
    val view = Intent(Intent.ACTION_VIEW, Uri.parse(target))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return try {
      context.startActivity(view)
      true
    } catch (e: ActivityNotFoundException) {
      false
    }
  }
}
`;
}

function providerKt(pkg, name) {
  return `package ${pkg}

import android.content.Context
import android.content.Intent
import expo.modules.widgets.ExpoWidgetsAppWidgetProvider

// Written by plugins/with-widget-links.js over expo-widgets' own provider: a sinko:// target opens the app (SinkoWidgetLinks).
class ${name}Provider : ExpoWidgetsAppWidgetProvider(${JSON.stringify(name)}) {
  override fun onReceive(context: Context, intent: Intent) {
    if (SinkoWidgetLinks.open(context, intent)) return
    super.onReceive(context, intent)
  }
}
`;
}

module.exports = function withWidgetLinks(config, props) {
  const names = (props && props.widgets) || [];
  return withDangerousMod(config, ['android', async (c) => {
    const pkg = AndroidConfig.Package.getPackage(c);
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SinkoWidgetLinks.kt'), linksKt(pkg));
    for (const name of names) {
      const file = path.join(dir, name + 'Provider.kt');
      if (!fs.existsSync(file)) throw new Error(`with-widget-links: expo-widgets did not write ${name}Provider.kt: list this plugin before expo-widgets.`);
      fs.writeFileSync(file, providerKt(pkg, name));
    }
    return c;
  }]);
};
