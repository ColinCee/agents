# One line per item in any Discord list reply: messages, search results, servers, channels or threads.
def parts:
  .content,
  (.embeds[]? | "[embed] " + ([.title, .description, (.fields[]? | "\(.name): \(.value)")] | map(select(.)) | join(" | "))),
  (.components // [] | [.. | objects | .content? // .label? | strings] | select(length > 0) | "[components] " + join(" | ")),
  (.poll // empty | "[poll] \(.question.text): " + ([.answers[].poll_media.text] | join(" / "))),
  (.sticker_items[]? | "[sticker] \(.name)"),
  (.attachments[]? | "[file] \(.filename) \(.url)"),
  (.message_snapshots[]?.message | "[forwarded]", parts);

def line:
  if .author then
    [ .id, .timestamp[:16] + "Z", .author.username + ":",
      (.referenced_message // empty | "[reply to \(.author.username) \(.id)]"),
      # Types 0, 19, 20 and 23 are written by a person or bot; the rest are notices such as joins and pins.
      (.type | select(IN(null, 0, 19, 20, 23) | not) | "[system type \(.)]"),
      parts ]
    | map(select(. != null and . != "")) | join(" ")
  else "\(.id) \(.name)" end
  # A line break in a message would otherwise let its text pass for another message.
  | gsub("[\r\n]+"; " / ");

if type == "array" then .[] | line
elif .messages then "\(.total_results) found, \(.messages | length) shown", (.messages[][] | line)
elif .threads then .threads[] | line
elif .id then line
else error("Discord: \(tojson)") end
