// Android: a text breaks its lines where React Native measured them.
//
// From Android 15, an app that targets API 35 or later gets TextViews that break lines by the drawn shape of the letters
// (useBoundsForWidth), while React Native 0.88 measures a text by the letters' advances (TextLayoutManager never turns useBoundsForWidth on
// for its own layouts). IBM Plex Sans Arabic draws some letters a little past their advance (آ, ز), so an Arabic text measured to fit one line
// needed a little more when it was drawn: its last word went onto a second line the view had no height for, and was lost ("آيباد سارة"
// showed "آيباد", "إضافة جهاز" showed "إضافة"). This theme's TextView style turns useBoundsForWidth off, as on Android 14 and earlier, so a
// text is drawn on the lines it was measured on. React Native's text view takes the theme's android:textViewStyle (it is an
// AppCompatTextView); text fields have their own style and keep Android's default.
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const STYLE = 'SinkoTextView';

module.exports = function withTextWidth(config) {
  return withAndroidStyles(config, (c) => {
    const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles;
    let xml = assignStylesValue(c.modResults, { add: true, parent: getAppThemeGroup(), name: 'android:textViewStyle', value: '@style/' + STYLE });
    xml = assignStylesValue(xml, { add: true, parent: { name: STYLE, parent: 'android:Widget.Material.TextView' },
      name: 'android:useBoundsForWidth', value: 'false' });
    c.modResults = xml;
    return c;
  });
};
