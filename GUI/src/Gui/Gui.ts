
import {
    LedMatrixInstance,
    Font
} from 'rpi-led-matrix';

import dotenv from 'dotenv';
dotenv.config();

import { BVG } from '../Applications/BVG';
import { OctoPrint } from '../Applications/OctoPrint';
import { Calendar } from '../Applications/Calendar';
import { Soccer } from '../Applications/Soccer';
import { School } from '../Applications/School';
import { GuiApplicationInterface } from '../Applications/Application.interface';
import { GuiHeader } from './GuiHeader';


type GuiOptions = {
    pathToConfigJson?: string,
    showHeader: boolean,
    matrix: LedMatrixInstance,
    header: {
        displayTime: boolean,
        displayDate: boolean,
        timeDateToggleTime: number,
        showWeather?: boolean,
    },
    title?: string
}

/**
 * Defines the new Main GUI for Uschi
 */

export class Gui {
    private pathToConfigJson: string | null;
    private options: GuiOptions
    private matrix: LedMatrixInstance
    private title: string = "Uschi"
    private header: GuiHeader

    private contentProviders: GuiApplicationInterface[] = []
    private currentContentProvider: GuiApplicationInterface | null = null;
    private currentContentProviderIndex: number = 0

    private headerHeight: number = 24;
    private footerHeight: number = 10;
    private padding: number = 3;

    private fonts: any;

    constructor(options: GuiOptions) {
        if (!options) {
            throw ("No Options given")
        }
        if (!options.matrix) {
            throw ("No Matrix given")
        }
        this.options = options;
        this.matrix = options.matrix;
        this.pathToConfigJson = options.pathToConfigJson || null
        this.title = options.title || "Uschi"

        this.fonts = {
            titleFont: new Font(
                'spleen-8x16.bdf',
                `${process.cwd()}/../GUI/fonts/spleen-8x16.bdf`
            ),
            subTitleFont: new Font(
                'spleen-8x16.bdf',
                `${process.cwd()}/../GUI/fonts/spleen-8x16.bdf`
            ),
            textFont: new Font(
                'spleen-5x8.bdf',
                `${process.cwd()}/../GUI/fonts/spleen-5x8.bdf`
            ),
            smallFont: new Font(
                '4x6.bdf',
                `${process.cwd()}/../GUI/fonts/4x6.bdf`
            )

        }
        this.header = new GuiHeader(this.options.header, this.fonts);
        // this.header.drawTime(this.matrix)

        this.initializeApplications()


        // Alle 15 Sekunden die Funktion ausführen
        setInterval(this.setCurrentContent, 5000); // 15000 ms = 15 Sekunden

        this.startGUI()


    }

    initializeApplications = async () => {
        /**
         * BVG
         */
        if (process.env.BVG_STATIONS) {
            const stations = process.env.BVG_STATIONS.split(' ');
            let bvg = new BVG(stations, this.fonts);
            this.contentProviders.push(bvg)
        }

        /**
         * OctoPrint
         */
        if (process.env.OCTO_API_URL && process.env.OCTO_API_KEY) {
            const apiKey: string = process.env.OCTO_API_KEY || '';
            const apiUrl: string = process.env.OCTO_API_URL || '';
            let octo = new OctoPrint(apiUrl, apiKey, this.fonts);
            try {
                const connection = await octo.hasConnection()
                if (!connection) {
                    console.log("OCTO No Connection given")
                    return;
                } else {
                    this.contentProviders.push(octo);
                }
            } catch (e) {
                console.log("cought Octo-Initialization Error")
            }
        } else {
            console.log("OCTO No ENVs given")
            console.log(process.env.OCTO_API_URL)
            console.log(process.env.OCTO_API_KEY)
        }

        /**
         * Calendar
         */

        if (process.env.CALENDAR_URL) {
            let calendar = new Calendar(process.env.CALENDAR_URL, this.fonts);
            this.contentProviders.push(calendar)
        }

        /**
         * Soccer
         */
        let soccerbl1 = new Soccer('bl1', this.fonts);
        let soccerbl2 = new Soccer('bl2', this.fonts);
        this.contentProviders.push(soccerbl1)
        this.contentProviders.push(soccerbl2)

        /**
         * School
         */
        let schoolHelena = new School({
            name: "Helena",
            plan: [
                //mo,   di,   mi, do, fr
                ["-", "Mu", "N", "E", "P"],     // 1.Stunde
                ["E", "Sp", "N", "D", "P"],     // 2.Stunde
                ["E", "Sp", "Sp", "N", "Ma"],   // 3.Stunde
                ["D", "G", "Ma", "N", "Ma"],    // 4.Stunde
                ["D", "Ma", "D", "D", "-"],     // 5.Stunde
                ["Ma", "E", "Ku", "Mu", "-"],   // 6.Stunde
                ["G", "-", "Ku", "G", "-"],     // 7.Stunde
            ],
            appointments:
                ["Mo: Karate, Di: Drums, Mi: Karate"]

        }, this.fonts);
        let schoolMathilda = new School(
            {
                name: "Mathilda",
                plan: [
                    //mo,   di,   mi,   do,   fr
                    ["De", "MB", "Sa", "De", "Ma"],     // 1.Stunde
                    ["Ma", "De", "De", "Mu", "De"],     // 2.Stunde
                    ["Mu", "Ku", "Ma", "De", "VHG"],    // 3.Stunde
                    ["Lk", "Ku", "VHG", "Ma", "Sa"],    // 4.Stunde
                    ["-", "Ma", "De", "De", "Sp"],      // 5.Stunde
                    ["-", "Sp", "Foe", "Sp", "-"],      // 6.Stunde
                    ["-", "-", "-", "-", "-"],          // 7.Stunde
                ],
                appointments:
                    ["Mo: Karate, Di: Drums, Do: Karate"]
            }, this.fonts);
        this.contentProviders.push(schoolHelena, schoolMathilda)



    }

    startGUI = () => {
        this.draw();
        this.matrix.afterSync((mat, dt, t) => {
            setTimeout(() => { this.draw(); this.matrix.sync() }, 1000);
        });
        this.matrix.sync();
    }

    setCurrentContent = () => {
        this.currentContentProviderIndex = (this.currentContentProviderIndex + 1) % this.contentProviders.length;
        this.currentContentProvider = this.contentProviders[this.currentContentProviderIndex]
        this.draw()
    }

    draw = () => {
        this.matrix.clear().brightness(20);
        this.drawHeader()
        this.drawContent()
        this.drawFooter()
        // this.matrix.sync();
    }

    private drawHeader = () => {
        // Uschi
        this.matrix.fgColor(0x075078);
        this.matrix.font(this.fonts.titleFont);
        this.matrix.drawText(this.title, 150, 2);
        this.matrix.drawLine(2, this.headerHeight, this.matrix.width() - 2, this.headerHeight);


        this.header.draw(this.matrix)

    }

    private drawContent = () => {
        if (this.currentContentProvider)
            this.currentContentProvider.drawToMatrix(this.matrix, this.padding, this.headerHeight + this.padding, this.matrix.width() - this.padding, this.matrix.height() - this.footerHeight - this.padding)



    }

    private drawFooter = () => {

        this.matrix.fgColor(0x075078);
        this.matrix.drawLine(2, this.matrix.height() - 10, this.matrix.width() - 2, this.matrix.height() - this.footerHeight)
        // add some necessary status information here


    }

}

