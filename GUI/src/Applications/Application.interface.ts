import { LedMatrixInstance } from "rpi-led-matrix";

export interface GuiApplicationInterface {
    drawToMatrix(matrix:LedMatrixInstance, x1:number, y1:number, x2:number, y:number):void
}