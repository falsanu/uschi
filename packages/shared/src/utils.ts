import dayjs from "dayjs";

export const umlautMap: Record<string, string> = {
  Ü: "UE",
  Ä: "AE",
  Ö: "OE",
  ü: "ue",
  ä: "ae",
  ö: "oe",
  ß: "ss",
};

export function replaceUmlaute(str: string) {
  return str
    .replace(/[ÜÄÖ][a-z]/g, (a) => {
      const big = umlautMap[a.slice(0, 1)];
      return big.charAt(0) + big.charAt(1).toLowerCase() + a.slice(1);
    })
    .replace(new RegExp("[" + Object.keys(umlautMap).join("|") + "]", "g"), (a) => umlautMap[a]);
}

export function getMinutes(now: Date, planned: Date) {
  return dayjs(planned).diff(dayjs(now), "minutes");
}

export function roundMinutes(date: Date) {
  date.setHours(date.getHours() + Math.round(date.getMinutes() / 60));
  date.setMinutes(0, 0, 0);
  return date;
}
