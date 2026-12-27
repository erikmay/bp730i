/* Hides the fonts installed on the Mac from PDFium. A font that is missing from the PDF then always
   comes from PDFium's built-in set, so a label looks the same on every machine. */

/* FPDF_SYSFONTINFO of fpdf_sysfontinfo.h, version 1. */
typedef struct FontInfo {
    int version;
    void (*release)(struct FontInfo *);
    void (*enum_fonts)(struct FontInfo *, void *mapper);
    void *(*map_font)(struct FontInfo *, int weight, int italic, int charset, int pitch, const char *face, int *exact);
    void *(*get_font)(struct FontInfo *, const char *face);
    unsigned long (*get_font_data)(struct FontInfo *, void *font, unsigned table, unsigned char *out, unsigned long size);
    unsigned long (*get_face_name)(struct FontInfo *, void *font, char *out, unsigned long size);
    int (*get_font_charset)(struct FontInfo *, void *font);
    void (*delete_font)(struct FontInfo *, void *font);
} FontInfo;

extern void FPDF_SetSystemFontInfo(FontInfo *info);

static void enum_fonts(FontInfo *i, void *m) { (void)i, (void)m; }
static void *map_font(FontInfo *i, int w, int it, int c, int p, const char *f, int *e) {
    (void)i, (void)w, (void)it, (void)c, (void)p, (void)f, (void)e;
    return 0;
}
static void *get_font(FontInfo *i, const char *f) { return (void)i, (void)f, (void *)0; }
static unsigned long get_font_data(FontInfo *i, void *h, unsigned t, unsigned char *o, unsigned long n) {
    (void)i, (void)h, (void)t, (void)o, (void)n;
    return 0;
}
static unsigned long get_face_name(FontInfo *i, void *h, char *o, unsigned long n) {
    (void)i, (void)h, (void)o, (void)n;
    return 0;
}
static int get_font_charset(FontInfo *i, void *h) { return (void)i, (void)h, 0; }
static void delete_font(FontInfo *i, void *h) { (void)i, (void)h; }

static FontInfo no_fonts = {
    1, 0, enum_fonts, map_font, get_font, get_font_data, get_face_name, get_font_charset, delete_font,
};

void bp730i_hide_system_fonts(void) { FPDF_SetSystemFontInfo(&no_fonts); }
