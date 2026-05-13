#include <reg51.h>

sfr AUXR = 0x8E;

void delay_ms(unsigned int ms) {
    unsigned int i, j;
    for (i = 0; i < ms; i++)
        for (j = 0; j < 120; j++);
}

void uart_init(void) {
    SCON = 0x50;
    TMOD |= 0x20;
    TH1 = 0xFD;
    TR1 = 1;
    TI = 1;
}

void main(void) {
    uart_init();
    while (1) {
        P1 = 0xFF;
        delay_ms(500);
        P1 = 0x00;
        delay_ms(500);
    }
}
