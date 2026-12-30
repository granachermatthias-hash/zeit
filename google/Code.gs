/** @OnlyCurrentDoc */
// Verbindungsstueck Online-Tagesnachweis: nimmt Eintraege der Seite an und schreibt sie in diese Tabelle.
// Blaetter: Personen (Schluessel | Name | Art | Zeitkonto Std. | Stand nach Monat | volljaehrig ab | Jahresurlaub Tage | Resturlaub Tage | Soll Std. je Tag), Eintraege, Abgesendet, Freigabe.
// Spalte D je nach Art: Minijob/Festangestellt = Zeitkonto-Stand, Sozialstunden = bestaetigte Reststunden. D, E und H traegt Matthias' Assistent nach der Monatskontrolle von Hand ein, das Skript liest sie nur.
// Resturlaub (H) = verfuegbare Tage nach dem Monat in E; Urlaubstage spaeterer, abgeschickter Monate zieht das Skript ab. 24.12. und 31.12. kosten keinen Urlaub.
// Monat wieder freigeben = Zeile in "Abgesendet" loeschen. Kuenftige Tage eines Monats eintragbar machen = Zeile mit dem Monat (JJJJ-MM) in "Freigabe".
// Volljaehrig (Spalte F) ist PFLICHT: "ja" oder bei Jugendlichen das Datum des 18. Geburtstags (TT.MM.JJJJ); bis dahin gelten die Jugendregeln. Ohne Angabe geht der Link nicht, damit es bei keiner Neuanlage vergessen wird.
// Einmalig im Editor ausfuehren nach Aenderungen an den Spalten ist NICHT noetig: blatt() traegt neue Spalten selbst nach.
// abkuerzung: kein Schutz gegen massenhaftes Ausprobieren von Schluesseln; nachruesten, falls die Adresse missbraucht wird.
var TAET = ['Kasse und Aufsicht', 'Handwerkliches', 'Büro', 'Veranstaltung', 'Sonstige'];
var ARTEN = ['Arbeit', 'Urlaub', 'Krankheit', 'Arbeitszeitausgleich'];
var FUER = ['AGH', 'Sozialstunden'], BEIDE = 'AGH + Sozialstunden'; // BEIDE = Art in Personen fuer jemanden, der beides macht; Spalte D/E dann wie bei Sozialstunden
var TZ = 'Europe/Berlin';
var KOPF_P = ['Schlüssel', 'Name', 'Art', 'Zeitkonto Std.', 'Stand nach Monat', 'volljährig (ja oder ab TT.MM.JJJJ)', 'Jahresurlaub Tage', 'Resturlaub Tage', 'Soll Std. je Tag'];
var AGH_WOCHE = 30; // AGH: hoechstens so viele Std. netto je Woche (Mo bis So); darueber nur Hinweis, keine Sperre
// Gesetzliche Grenzen: stufen = [Arbeitszeit ueber Std., Pause Min.], max = Std. Arbeit am Tag, ruhe = Std. zwischen zwei Arbeitstagen.
// Erwachsene: ArbZG Paragraf 3, 4, 5. Jugendliche: JArbSchG Paragraf 8, 11, 13. Dieselben zwei Funktionen stehen in index.html.
function regeln(jung) { return jung ? {stufen: [[6, 60], [4.5, 30]], max: 8, ruhe: 12} : {stufen: [[9, 45], [6, 30]], max: 10, ruhe: 11}; }
// Arbeitszeit in Std. nach Pausenabzug. Die Luecke zwischen zwei Arbeitszeiten zaehlt als Pause. Es wird nie mehr abgezogen, als die Grenze verlangt.
function netto(x, R) {
  var p = (min(x.e) - min(x.b) + (x.b2 ? min(x.e2) - min(x.b2) : 0)) / 60, luecke = x.b2 ? min(x.b2) - min(x.e) : 0, deckel = Infinity;
  for (var i = 0; i < R.stufen.length; i++) {
    var w = Math.min(p - Math.max(0, R.stufen[i][1] - luecke) / 60, deckel);
    if (w > R.stufen[i][0]) return w;
    deckel = R.stufen[i][0];
  }
  return Math.min(p, deckel);
}
// Pause in Min., die bestaetigt werden muss (0 = keine): Pause der Stufe, die fuer den Tag gilt, auch wenn der Abzug genau auf der Grenze endet. Dieselbe Rechnung steht in index.html (stufe).
function pauseMin(x, R) {
  var p = (min(x.e) - min(x.b) + (x.b2 ? min(x.e2) - min(x.b2) : 0)) / 60, luecke = x.b2 ? min(x.b2) - min(x.e) : 0;
  var st = R.stufen.filter(function (s, i) { return p - Math.max(0, (R.stufen[i + 1] || [0, 0])[1] - luecke) / 60 > s[0]; })[0];
  return st ? st[1] : 0;
}
// Wer AGH und Sozialstunden macht (Art BEIDE), waehlt je Arbeitszeit, wofuer sie zaehlt. Fehlende Pause geht von AGH ab (Matthias 30.12.2026), nur wenn dort nichts mehr uebrig ist, von den Sozialstunden. Dieselbe Funktion steht in index.html.
function teile(x, R, f, f2) {
  var a = (min(x.e) - min(x.b)) / 60, b = x.b2 ? (min(x.e2) - min(x.b2)) / 60 : 0, ab = a + b - netto(x, R);
  var i = (f === 'AGH') !== (f2 === 'AGH') ? (f === 'AGH' ? 0 : 1) : a > b ? 0 : 1, v = [a, b], n = Math.min(ab, v[i]);
  v[i] -= n; v[1 - i] -= ab - n; return v;
}
function neben(dat, n) { var x = new Date(dat + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function zahl(t) { return parseFloat(String(t).replace(',', '.')); }
// Stunden einer Zeile aus "Eintraege": gespeicherter Wert, bei alten Zeilen ohne Wert aus den Uhrzeiten
function stunden(r, R) { if (!r[3] || (r[9] || 'Arbeit') !== 'Arbeit') return 0; return r[11] ? zahl(r[11]) : netto({b: r[3], e: r[4], b2: r[7], e2: r[8]}, R); }
// Feiertage Rheinland-Pfalz, 24.12. und 31.12. (frei) und Wochenenden: kein Soll. Ostern nach Gauss/Butcher, dieselbe Liste steht in index.html.
function sollFrei(dat) {
  var j = +dat.slice(0, 4), t = new Date(dat + 'T12:00:00Z').getUTCDay();
  if (t === 0 || t === 6 || ['01-01', '05-01', '10-03', '11-01', '12-24', '12-25', '12-26', '12-31'].indexOf(dat.slice(5)) >= 0) return true;
  var a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), q = h + l - 7 * m + 114;
  var ostern = j + '-0' + Math.floor(q / 31) + '-' + ('0' + (q % 31 + 1)).slice(-2);
  return [-2, 1, 39, 50, 60].some(function (n) { return neben(ostern, n) === dat; });
}
function montag(dat) { var x = new Date(dat + 'T12:00:00Z'); return neben(dat, -((x.getUTCDay() + 6) % 7)); }
function iso(t) { var m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t || ''); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : (/^\d{4}-\d{2}-\d{2}$/.test(t || '') ? t : ''); }

function blatt(name, kopf) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, s.getMaxRows(), kopf.length).setNumberFormat('@'); // alles als Text, sonst macht Google aus "09:00" eine Zahl
    s.getRange(1, 1, 1, kopf.length).setValues([kopf]).setFontWeight('bold');
    s.setFrozenRows(1);
  } else if (s.getRange(1, kopf.length).getDisplayValue() !== kopf[kopf.length - 1]) { // neue Spalten nachtragen
    s.getRange(1, 1, s.getMaxRows(), kopf.length).setNumberFormat('@');
    s.getRange(1, 1, 1, kopf.length).setValues([kopf]).setFontWeight('bold');
  }
  return s;
}
function zeilen(s) { return s.getLastRow() < 2 ? [] : s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getDisplayValues(); }
function min(t) { var p = t.split(':'); return p[0] * 60 + +p[1]; }
function zeitOk(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
function datumOk(d, ym) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.slice(0, 7) !== ym) return false;
  var x = new Date(d + 'T12:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === d;
}
function monatOk(ym) { // nur laufender Monat und Vormonat
  var j = new Date(), v = new Date(j.getFullYear(), j.getMonth() - 1, 15);
  return ym === Utilities.formatDate(j, TZ, 'yyyy-MM') || ym === Utilities.formatDate(v, TZ, 'yyyy-MM');
}

function doPost(e) {
  var out = {ok: false}, lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var d = JSON.parse(e.postData.contents), k = String(d.k || ''), ym = String(d.ym || '');
    if (!/^[a-z0-9]{4,12}$/.test(k)) throw new Error('link');
    var P = blatt('Personen', KOPF_P);
    var p = zeilen(P).filter(function (r) { return r[0] === k; })[0];
    if (!p) throw new Error('link');
    if (!/^ja$/i.test((p[5] || '').trim()) && !iso(p[5])) throw new Error('alter');
    // Folgemonat: ansehen und eintragen, sobald er im Blatt Freigabe steht; abschicken erst, wenn er laeuft
    var F = blatt('Freigabe', ['Monat', 'Freigegeben am']), j = new Date(), folge = Utilities.formatDate(new Date(j.getFullYear(), j.getMonth() + 1, 15), TZ, 'yyyy-MM');
    var freigabe = function (m) { return zeilen(F).some(function (r) { return r[0] === m; }); }, frei = freigabe(ym);
    if (!monatOk(ym) && !(ym === folge && frei && d.a !== 'absenden')) throw new Error('monat');
    var E = blatt('Einträge', ['Schlüssel', 'Name', 'Datum', 'Beginn', 'Ende', 'Tätigkeit', 'Geändert', 'Beginn 2', 'Ende 2', 'Tagesart', 'Pause Min.', 'Stunden', 'Pause bestätigt', 'Wofür', 'Wofür 2', 'AGH Std.', 'Sozialstunden Std.']);
    var A = blatt('Abgesendet', ['Schlüssel', 'Name', 'Monat', 'Abgesendet am']);
    var zu = zeilen(A).filter(function (r) { return r[0] === k && r[2] === ym; })[0];
    var jetzt = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy HH:mm'), heute = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var vollj = iso(p[5]), R = function (dat) { return regeln(vollj && dat < vollj); };
    var alle = zeilen(E), zeileVon = function (dat) { for (var i = 0; i < alle.length; i++) if (alle[i][0] === k && alle[i][2] === dat) return i + 2; return 0; };

    if (d.a !== 'laden' && zu) throw new Error('gesperrt');
    if (d.a === 'speichern') {
      if (!Array.isArray(d.tage) || !d.tage.length || d.tage.length > 31) throw new Error('eingabe');
      var art = d.art === undefined ? 'Arbeit' : String(d.art), x = {b: '', e: '', t: '', b2: '', e2: ''};
      if (ARTEN.indexOf(art) < 0) throw new Error('eingabe');
      if (art === 'Arbeit') {
        x = {b: String(d.b), e: String(d.e), t: d.t, b2: String(d.b2 || ''), e2: String(d.e2 || '')}; // b2/e2: zweite Arbeitszeit am selben Tag, freiwillig
        if (!zeitOk(x.b) || !zeitOk(x.e) || min(x.e) <= min(x.b) || TAET.indexOf(x.t) < 0) throw new Error('eingabe');
        if ((x.b2 || x.e2) && (!zeitOk(x.b2) || !zeitOk(x.e2) || min(x.b2) < min(x.e) || min(x.e2) <= min(x.b2))) throw new Error('eingabe');
      }
      var fuer = p[2] === BEIDE && art === 'Arbeit' ? [String(d.f || ''), x.b2 ? String(d.f2 || '') : ''] : null;
      if (fuer && (FUER.indexOf(fuer[0]) < 0 || (x.b2 && FUER.indexOf(fuer[1]) < 0))) throw new Error('fuer');
      d.tage.forEach(function (dat) { if (!datumOk(dat, ym)) throw new Error('eingabe'); if (dat > heute && !frei) throw new Error('zukunft'); });
      // Arbeitszeiten je Tag (Minuten ab Mitternacht) dieser Person, mit den neuen Tagen schon eingesetzt: fuer die Ruhezeit
      var zeiten = {};
      alle.forEach(function (r) { if (r[0] === k && r[3] && (r[9] || 'Arbeit') === 'Arbeit') zeiten[r[2]] = [min(r[3]), min(r[8] || r[4])]; });
      d.tage.forEach(function (dat) { if (art === 'Arbeit') zeiten[dat] = [min(x.b), min(x.e2 || x.e)]; else delete zeiten[dat]; });
      if (art === 'Arbeit') d.tage.forEach(function (dat) {
        var G = R(dat), v = zeiten[neben(dat, -1)], n = zeiten[neben(dat, 1)];
        if (netto(x, G) > G.max) throw new Error('max');
        if (pauseMin(x, G) && d.pause !== true) throw new Error('pause');
        if (v && 1440 - v[1] + zeiten[dat][0] < G.ruhe * 60) throw new Error('ruhe');
        if (n && 1440 - zeiten[dat][1] + n[0] < R(neben(dat, 1)).ruhe * 60) throw new Error('ruhe');
      });
      d.tage.forEach(function (dat) {
        var z = zeileVon(dat), w = [k, p[1], dat, x.b, x.e, x.t, jetzt, x.b2, x.e2, art, '', '', '', '', '', '', ''];
        if (art === 'Arbeit') { var h = netto(x, R(dat)), anw = (min(x.e) - min(x.b) + (x.b2 ? min(x.e2) - min(x.b2) : 0)) / 60; w[10] = String(Math.round((anw - h) * 60)); w[11] = h.toFixed(2).replace('.', ','); var pm = pauseMin(x, R(dat)); if (pm) w[12] = 'ja, ' + pm + ' Min.'; }
        if (fuer) {
          var te = teile(x, R(dat), fuer[0], fuer[1]); w[13] = fuer[0]; w[14] = fuer[1];
          FUER.forEach(function (f, i) { w[15 + i] = ((fuer[0] === f ? te[0] : 0) + (fuer[1] === f ? te[1] : 0)).toFixed(2).replace('.', ','); });
        }
        if (z) E.getRange(z, 1, 1, w.length).setValues([w]); else { E.appendRow(w); alle.push(w); }
      });
    } else if (d.a === 'loeschen') {
      if (!datumOk(String(d.datum), ym)) throw new Error('eingabe');
      var z = zeileVon(d.datum); if (z) E.deleteRow(z);
    } else if (d.a === 'absenden') {
      A.appendRow([k, p[1], ym, jetzt]); zu = [k, p[1], ym, jetzt];
    } else if (d.a !== 'laden') throw new Error('eingabe');

    var ein = {}, mein = zeilen(E).filter(function (r) { return r[0] === k; }), stand = /^\d{4}-\d{2}$/.test(p[4] || '') ? p[4] : '';
    mein.forEach(function (r) { if (r[2].slice(0, 7) === ym) { var x = {b: r[3], e: r[4], t: r[5], art: r[9] || 'Arbeit'}; if (r[7]) { x.b2 = r[7]; x.e2 = r[8]; } if (r[13]) { x.f = r[13]; x.f2 = r[14] || ''; } ein[r[2]] = x; } });
    out = {ok: true, name: p[1], art: p[2], eintraege: ein, gesendet: zu ? zu[3] : null, heute: heute, frei: frei, folge: freigabe(folge), vollj: vollj || null};
    // Zeitkonto-Stand fuer Minijob und Festangestellte (Stand nach Matthias' Kontrolle): wird von Hand aus dem Zeitkonto uebertragen (Spalte D Stunden, E Monat JJJJ-MM), das Skript liest nur
    var lohn = p[2] === 'Minijob' || p[2] === 'Festangestellt';
    if (lohn && p[3] && stand) out.konto = {std: p[3], bis: stand};
    // Festangestellte mit Soll (Spalte I): monat = Plus/Minus des angezeigten Monats, laeuft mit jedem gespeicherten Tag mit; saldo (Gesamt) = Stand plus abgeschickte Monate danach, aendert sich also nur mit "Monat abschicken". Arbeit = Stunden minus Soll, Arbeitszeitausgleich = minus Soll, Urlaub und Krankheit neutral, leere Tage zaehlen nicht.
    // abkuerzung: ein Soll fuer alle Tage; aendert sich der Vertrag, erst Stand (D/E) bis dahin nachtragen, dann das Soll aendern.
    var ab = {}; zeilen(A).forEach(function (r) { if (r[0] === k) ab[r[2]] = 1; }); // abgeschickte Monate dieser Person
    if (out.konto && p[2] === 'Festangestellt' && zahl(p[8]) > 0) {
      var sal = zahl(p[3]), mon = 0; mein.forEach(function (r) {
        var a = r[9] || 'Arbeit', soll = sollFrei(r[2]) ? 0 : zahl(p[8]), v = a === 'Arbeit' ? stunden(r, R(r[2])) - soll : a === 'Arbeitszeitausgleich' ? -soll : 0;
        if (r[2].slice(0, 7) > stand && ab[r[2].slice(0, 7)]) sal += v;
        if (r[2].slice(0, 7) === ym) mon += v;
      });
      out.konto.saldo = Math.round(sal * 100) / 100;
      if (ym > stand) out.konto.monat = Math.round(mon * 100) / 100; // nur der angezeigte Monat; steckt er schon im Stand, entfaellt die Zeile
    }
    // Urlaub: zaehlt erst, wenn der Monat abgeschickt ist
    if (lohn && !isNaN(zahl(p[7]))) {
      var weg = 0;
      mein.forEach(function (r) { var m = r[2].slice(0, 7); if (r[9] === 'Urlaub' && m > stand && ab[m] && !/-12-(24|31)$/.test(r[2])) weg++; });
      out.urlaub = {jahr: p[6] || '', rest: zahl(p[7]) - weg};
    }
    // Stunden einer Zeile fuer AGH oder Sozialstunden; bei BEIDE aus den eigenen Spalten, alte Zeilen ohne Auswahl zaehlen als Sozialstunden
    var anteil = function (r, f) { return p[2] !== BEIDE ? stunden(r, R(r[2])) : r[13] ? zahl(r[15 + FUER.indexOf(f)]) : f === 'AGH' ? 0 : stunden(r, R(r[2])); };
    // Sozialstunden: Kontingent laeuft mit jedem gespeicherten Tag herunter; "best" ist der von Matthias bestaetigte Rest
    if ((p[2] === 'Sozialstunden' || p[2] === BEIDE) && stand && !isNaN(zahl(p[3]))) {
      var neu = 0; mein.forEach(function (r) { if (r[2].slice(0, 7) > stand) neu += anteil(r, 'Sozialstunden'); });
      out.soz = {best: zahl(p[3]), bis: stand, offen: zahl(p[3]) - neu};
    }
    if (p[2] === BEIDE) { out.agh = 0; mein.forEach(function (r) { if (r[2].slice(0, 7) === ym) out.agh += anteil(r, 'AGH'); }); }
    if (p[2] === 'AGH' || p[2] === BEIDE) {
      var wo = {}; mein.forEach(function (r) { var m = montag(r[2]); wo[m] = (wo[m] || 0) + anteil(r, 'AGH'); });
      out.woche = Object.keys(wo).sort().filter(function (m) { return wo[m] > AGH_WOCHE && (m.slice(0, 7) === ym || neben(m, 6).slice(0, 7) === ym); }).map(function (m) { return {ab: m, std: wo[m]}; });
    }
  } catch (err) { out.fehler = String(err.message); }
  finally { try { lock.releaseLock(); } catch (x) {} }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('bereit'); }
// Einmalig im Editor ausfuehren: legt drei erfundene Personen an (nur fuer das Muster).
function musterPersonen() {
  var P = blatt('Personen', KOPF_P);
  if (P.getLastRow() < 2) [['k7m2', 'Max Mustermann', 'Minijob', '', '', 'ja'], ['r4t9', 'Erika Beispiel', 'AGH', '', '', 'ja'], ['w3x8', 'Jonas Probe', 'Sozialstunden', '', '', 'ja']].forEach(function (r) { P.appendRow(r); });
}
