import { LedMatrix } from 'rpi-led-matrix';

import { matrixOptions, runtimeOptions } from './config/_config';


import { Gui } from './Gui/Gui';
import dotenv from 'dotenv';
dotenv.config();
console.log(process.env);

(async () => {
  try {
    /**
     * Instanciate new Matrix, clear it and set the drawing color to white
     */
    const matrix = new LedMatrix(matrixOptions, runtimeOptions);
    matrix.clear().fgColor(0xffffff).brightness(100);
    const gui = new Gui({ title: "Uschi", showHeader: true, matrix: matrix, header: { displayDate: true, displayTime: true, timeDateToggleTime: 10000, showWeather: true } })
  } catch (error) {
    console.error(`${__filename} caught: `, error);
  }
})();
