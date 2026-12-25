import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig, setConfig } from "./config.js";
import { lessonVideo, parseVideo } from "./video.js";

setConfig(readConfig({ DATABASE_URL: "postgresql://local/prueba" }));

const embed = (input: string) => {
  const video = parseVideo(input);
  return video && "embedUrl" in video ? video.embedUrl : video;
};

test("reconoce YouTube en todas sus formas", () => {
  const plain = "https://www.youtube-nocookie.com/embed/kWsZrtGFip0?rel=0&playsinline=1";
  for (const link of [
    "https://www.youtube.com/watch?v=kWsZrtGFip0",
    "https://youtube.com/watch?feature=share&v=kWsZrtGFip0",
    "https://m.youtube.com/watch?v=kWsZrtGFip0&list=PL123",
    "https://youtu.be/kWsZrtGFip0?si=abc",
    "https://www.youtube.com/shorts/kWsZrtGFip0",
    "https://www.youtube.com/live/kWsZrtGFip0?feature=shared",
    "https://www.youtube.com/embed/kWsZrtGFip0",
    "youtube.com/watch?v=kWsZrtGFip0",
    "kWsZrtGFip0",
    '<iframe width="560" src="https://www.youtube.com/embed/kWsZrtGFip0" allowfullscreen></iframe>'
  ]) {
    assert.equal(embed(link), plain, link);
  }
  assert.equal(embed("https://youtu.be/kWsZrtGFip0?t=1m30s"), `${plain}&start=90`);
  assert.equal(embed("https://www.youtube.com/watch?v=kWsZrtGFip0&t=45"), `${plain}&start=45`);
});

test("reconoce Vimeo con su clave, Drive y archivos sueltos", () => {
  assert.equal(embed("https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789");
  assert.equal(embed("https://vimeo.com/123456789/abcdef1234"), "https://player.vimeo.com/video/123456789?h=abcdef1234");
  assert.equal(embed("https://player.vimeo.com/video/123456789?h=abcdef1234"), "https://player.vimeo.com/video/123456789?h=abcdef1234");
  assert.equal(
    embed("https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing"),
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMn/preview"
  );
  assert.deepEqual(parseVideo("https://cdn.pruebas.local/induccion.MP4?x=1"), {
    provider: "FILE",
    url: "https://cdn.pruebas.local/induccion.MP4?x=1",
    mimeType: "video/mp4"
  });
});

test("rechaza lo que no se puede mostrar", () => {
  for (const link of [
    "",
    "hola que tal",
    "https://www.youtube.com/@canal",
    "https://www.youtube.com/playlist?list=PL123",
    "https://sitio.example/video",
    "javascript:alert(1)",
    "http://sitio.example/a.mp4"
  ]) {
    assert.equal(parseVideo(link), null, link);
  }
});

test("el archivo subido manda sobre el enlace", () => {
  const video = lessonVideo({
    videoUrl: "https://youtu.be/kWsZrtGFip0",
    videoEmbed: null,
    videoAsset: { id: "abc", private: true, mimeType: "video/mp4" }
  });
  assert.ok(video?.provider === "FILE" && video.url.startsWith("/assets/abc/file?e="));
});
