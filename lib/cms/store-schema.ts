// Existing migration-owned names only. Request values never become identifiers.
export type Field = readonly [path: string, column: string];
const common: Field[] = [
  ["title", "title"], ["slug", "slug"], ["excerpt", "excerpt"], ["body", "body"],
  ["firstPublishedAt", "first_published_at"],
];
const palette: Field[] = [
  ["palette.mode", "palette_mode"], ["palette.background", "palette_background"],
  ["palette.colourA", "palette_colour_a"], ["palette.colourB", "palette_colour_b"],
  ["palette.accent", "palette_accent"],
];
const project: Field[] = [
  ...common, ["cover", "cover_id"], ["film", "film_id"], ["credits", "credits"], ["year", "year"],
];
const settings: Field[] = [
  ["intro", "intro"], ["contactEmail", "contact_email"], ["featuredPhotoId", "featured_photo_id"],
  ["ambientAudio", "ambient_audio_id"], ["newsletterEnabled", "newsletter_enabled"],
  ["homepage.palette.fluidA", "homepage_palette_fluid_a"],
  ["homepage.palette.fluidB", "homepage_palette_fluid_b"],
  ["homepage.palette.background", "homepage_palette_background"],
  ...["photography", "journal", "video", "fashion"].flatMap(section => [
    [`homepage.${section}.source`, `homepage_${section}_source`],
    [`homepage.${section}.photographId`, `homepage_${section}_photograph_id`],
    [`homepage.${section}.image`, `homepage_${section}_image_id`],
  ] as Field[]),
  ["videoPage.heading", "video_page_heading"], ["videoPage.intro", "video_page_intro"],
  ["videoPage.featuredVideo", "video_page_featured_video_id"],
];
export const tables = {
  posts: { main: "posts", versions: "_posts_v", fields: [...common, ...palette], relationships: ["mediaReferences"], lockColumn: "posts_id" },
  videos: { main: "videos", versions: "_videos_v", fields: [...project, ["videoSource", "video_source"], ["youtubeUrl", "youtube_url"]] as Field[], relationships: ["gallery", "turntableFrames", "mediaReferences"], lockColumn: "videos_id" },
  "fashion-projects": { main: "fashion_projects", versions: "_fashion_projects_v", fields: [...project, ...palette], relationships: ["gallery", "turntableFrames", "mediaReferences"], lockColumn: "fashion_projects_id" },
  "site-settings": { main: "site_settings", versions: "_site_settings_v", fields: settings, relationships: ["mediaReferences"], lockColumn: null },
} as const;

export const settingsArrays = [
  { path: "socialLinks", main: "site_settings_social_links", versions: "_site_settings_v_version_social_links", fields: [["label", "label"], ["url", "url"]] as Field[] },
  { path: "colourPhotoIds", main: "site_settings_colour_photo_ids", versions: "_site_settings_v_version_colour_photo_ids", fields: [["photographId", "photograph_id"]] as Field[] },
  { path: "monochromePhotoIds", main: "site_settings_monochrome_photo_ids", versions: "_site_settings_v_version_monochrome_photo_ids", fields: [["photographId", "photograph_id"]] as Field[] },
  { path: "videoPage.orderedVideos", main: "video_order", versions: "_video_order_v", fields: [["video", "video_id"]] as Field[] },
] as const;
