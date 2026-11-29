
import axios from "axios";
import { icsCalendarToObject, type VCalendar, type VEvent } from "ts-ics";
import { FontInstance } from 'rpi-led-matrix';
import { LedMatrixInstance } from 'rpi-led-matrix';
import { drawTextLineHelper } from '../../utils';
import { GuiApplicationInterface } from "../Application.interface";


export class Calendar implements GuiApplicationInterface {
    
    private calendar: any;
    private eventsToShow: VEvent[] = [];
    private font: FontInstance;

    constructor(calendar_url:string, fonts:any) {
        this.font = fonts.textFont;
        //read ics
        if (!calendar_url) {
            console.log("No Webcal URL set.")
            return;
        }
        
        
        this.initEverything(calendar_url)

        setInterval(()=>{
            console.log("Updating Calender");
            this.updateCalendar(calendar_url)
        }, 600000)
    }

    initEverything = async (calendarUrl:string)=>{
        // A failed initial fetch must never kill the child; the interval retries.
        try {
            this.calendar = await this.createCalendar(calendarUrl);
        } catch (error: any) {
            console.error('[Calendar] initial fetch failed, will retry on interval:', error?.message ?? error);
            return;
        }
        this.eventsToShow = this.pickNextEvents(4);
    }

    updateCalendar = async (calendarUrl:string)=>{
        try {
            this.calendar = await this.createCalendar(calendarUrl);
            this.eventsToShow = this.pickNextEvents(4);
        } catch (error: any) {
            console.error('[Calendar] update failed, keeping last events:', error?.message ?? error);
        }
    }
    createCalendar = async (calendarUrl:string):Promise<VCalendar> => {
        const calendarString = await axios.get(calendarUrl)
        let c = icsCalendarToObject(calendarString.data);
        c.events?.sort((a: VEvent, b: VEvent) => {
            return +new Date(a.start.date) - +new Date(b.start.date);
        });
        
        console.log("Events: ", c.events?.length)
        
        return c
    }

    pickNextEvents(amount:number):VEvent[] {
        let events:VEvent[] = []
        if (!this.calendar?.events) {
            return events;
        }
        const now = new Date().getTime()
        let counter = 0;
        events = this.calendar.events.filter((event:VEvent)=>{
            if(counter < amount && event.start.date.getTime() > now){
                counter ++;
                return event
            }
        })

        events.map((e:VEvent)=>{
            console.log("Text", e.summary)
            console.log("Datum", e.start.date.toLocaleString("de-DE"))
        })
        return events;
    }

    drawToMatrix(matrix: LedMatrixInstance, x1=0, y1=0, x2=0, y2=0) {
        matrix.font(this.font);
        matrix.fgColor(0xffffff);
    
        const zeile1Offset = y1;
        const zeile2Offset = y1+10;
        
        if (this.eventsToShow.length > 0) {
            this.eventsToShow.forEach((e: VEvent, i) => {
                const dateString:string = e.start.date.toLocaleString("de-DE") || '';
                matrix.fgColor(0xa36b4d);
                drawTextLineHelper(dateString, 10, zeile1Offset + (i * 22), matrix, this.font, false); // write direction
                matrix.fgColor(0xffffff);
                drawTextLineHelper(e.summary,  10, zeile2Offset + (i * 22), matrix, this.font, false); // write direction
          });
        }
      }
    
}

//const cal = new Calendar();