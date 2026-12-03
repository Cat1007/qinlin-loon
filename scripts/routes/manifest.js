(() => {
  const response = {"status":200,"headers":{"Cache-Control":"no-store","Content-Type":"application/manifest+json; charset=utf-8"},"body":"{\n  \"name\": \"亲邻开门\",\n  \"short_name\": \"亲邻开门\",\n  \"lang\": \"zh-CN\",\n  \"start_url\": \"/\",\n  \"scope\": \"/\",\n  \"display\": \"standalone\",\n  \"orientation\": \"portrait\",\n  \"background_color\": \"#070F18\",\n  \"theme_color\": \"#070F18\",\n  \"icons\": [\n    {\n      \"src\": \"https://raw.githubusercontent.com/Cat1007/qinlin-loon/main/assets/icon-180.png\",\n      \"sizes\": \"180x180\",\n      \"type\": \"image/png\",\n      \"purpose\": \"any\"\n    }\n  ]\n}"};
  $done({ response });
})();
