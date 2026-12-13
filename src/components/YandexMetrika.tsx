"use client";

// Яндекс Метрика. Подключается один раз в корневом макете и работает на всех страницах.
// Next.js меняет страницы без перезагрузки, поэтому каждый переход отправляется в Метрику отдельным
// просмотром — иначе в отчётах была бы только первая открытая страница.

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Загрузчик Метрики: до появления tag.js ym() складывает команды в очередь. */
const LOADER =
  '(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};' +
  "m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}" +
  'k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})' +
  '(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");';

/** Команды, которые принимает ym(). */
type MetrikaCommand = "init" | "hit" | "reachGoal";

type MetrikaWindow = Window & {
  ym?: (counterId: number, command: MetrikaCommand, ...args: unknown[]) => void;
};

interface Props {
  /** Номер счётчика из Метрики. Пусто или мусор — счётчик не подключается. */
  counterId: string;
  /** Вебвизор: видеозапись сессий (видит и набранный в полях текст). */
  webvisor?: boolean;
}

export function YandexMetrika({ counterId, webvisor = false }: Props) {
  const pathname = usePathname();
  const id = Number(counterId);
  const enabled = Number.isInteger(id) && id > 0;

  /** адрес предыдущей страницы — Метрика считает его источником перехода внутри сайта */
  const previousUrl = useRef<string | null>(null);
  /** первый просмотр уже отправил init: считаем только переходы */
  const firstPage = useRef(true);

  useEffect(() => {
    if (!enabled) return;
    const url = window.location.href;
    if (firstPage.current) {
      firstPage.current = false;
      previousUrl.current = url;
      return;
    }
    const ym = (window as MetrikaWindow).ym;
    if (!ym) return;
    ym(id, "hit", url, { title: document.title, referer: previousUrl.current ?? document.referrer });
    previousUrl.current = url;
  }, [pathname, enabled, id]);

  if (!enabled) return null;

  return (
    <>
      <Script id="yandex-metrika" strategy="afterInteractive">
        {`${LOADER}ym(${id},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true${
          webvisor ? ",webvisor:true" : ""
        }});`}
      </Script>
      {/* посетитель без JavaScript: Метрика считает просмотр по этому пикселю */}
      <noscript>
        <div>
          <img src={`https://mc.yandex.ru/watch/${id}`} alt="" style={{ position: "absolute", left: "-9999px" }} />
        </div>
      </noscript>
    </>
  );
}
