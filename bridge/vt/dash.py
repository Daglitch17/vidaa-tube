"""A DASH manifest (MPD) for the streams the bridge chose, for Shaka Player on the TV.

YouTube's separate audio and video files are "on demand" DASH files: each one carries its index (sidx for MP4,
Cues for WebM), and the player reply gives where the init part and the index are (initRange, indexRange).
That is all a SegmentBase manifest needs. Each file's address points at the bridge (/vp/<id>/<itag>), which
fetches the bytes from YouTube for the TV.
"""

from xml.sax.saxutils import escape, quoteattr


def _duration(seconds):
    return "PT%.3fS" % max(seconds, 0)


def _representation(fmt, base_url):
    attrs = ['id="%d"' % fmt["itag"], "codecs=%s" % quoteattr(fmt["codecs"]),
             'bandwidth="%d"' % max(fmt["bitrate"], 1)]
    if fmt["kind"] == "video":
        if fmt["width"]:
            attrs.append('width="%d"' % fmt["width"])
        attrs.append('height="%d"' % fmt["height"])
        if fmt["fps"]:
            attrs.append('frameRate="%d"' % fmt["fps"])
    elif fmt["sampleRate"]:
        attrs.append('audioSamplingRate="%d"' % fmt["sampleRate"])
    lines = ["      <Representation %s>" % " ".join(attrs)]
    if fmt["kind"] == "audio":
        lines.append('        <AudioChannelConfiguration '
                     'schemeIdUri="urn:mpeg:dash:23003:3:audio_channel_configuration:2011" value="%d"/>'
                     % (fmt["channels"] or 2))
    lines.append("        <BaseURL>%s</BaseURL>" % escape(base_url))
    lines.append('        <SegmentBase indexRange="%d-%d">' % fmt["index"])
    lines.append('          <Initialization range="%d-%d"/>' % fmt["init"])
    lines.append("        </SegmentBase>")
    lines.append("      </Representation>")
    return lines


def build_mpd(video_id, chosen, url_for):
    """chosen: the result of InnerTube.streams() in "dash" mode. url_for(fmt) -> the address the TV fetches."""
    reply = chosen["reply"]
    durations = [f["approxMs"] / 1000.0 for f in chosen["video"] + [chosen["audio"]] if f and f["approxMs"]]
    duration = max(durations) if durations else float(reply["duration"])
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" '
           'type="static" mediaPresentationDuration="%s" minBufferTime="PT1.500S">' % _duration(duration),
           '  <Period id="0" start="PT0S">']
    video = chosen["video"]
    if video:
        out.append('    <AdaptationSet id="0" contentType="video" mimeType=%s subsegmentAlignment="true" '
                   'subsegmentStartsWithSAP="1">' % quoteattr(video[0]["mime"]))
        for fmt in video:
            out.extend(_representation(fmt, url_for(fmt)))
        out.append("    </AdaptationSet>")
    audio = chosen["audio"]
    if audio:
        lang = ""
        if audio.get("audioTrackId"):
            lang = ' lang=%s' % quoteattr(audio["audioTrackId"].split(".")[0])
        out.append('    <AdaptationSet id="1" contentType="audio" mimeType=%s%s subsegmentAlignment="true">'
                   % (quoteattr(audio["mime"]), lang))
        out.extend(_representation(audio, url_for(audio)))
        out.append("    </AdaptationSet>")
    out.append("  </Period>")
    out.append("</MPD>")
    return "\n".join(out) + "\n"
