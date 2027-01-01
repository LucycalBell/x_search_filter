    const TARGET_URL = [
    "twitter.com/search",
    "twitter.com/hashtag",
    "twitter.com/i/trending",
    "twitter.com/explore"
    ];
    const DEFAULT_ICON_NAME = "default_profile_normal.png";
    const POST_CLASS = [
        ["tweet", 3, "article"]
    ];
    const TWEET_DATA = "tweet";
    const TWEET_TEXT = "tweetText";
    const LINK_IMG_STR = "card.layoutLarge.media";
    const CARD_SCOPE_2026_12 = ':is(article, [id$="-attachments"])';
    const CARD_LINK_ATTRIBUTES = ["href", "title", "aria-label"];
    const CARD_SLIDE_SELECTOR = '[data-card-slide="true"], [data-testid^="Carousel-slideClickCaptureWrapper-"]';
    const LINK_NO_IMG_STR = "card.wrapper";
    const DATA_XFILTER_HIDDEN = "data-xfilter-hidden";
    const TYPE_ARRAY = 0;
    const TYPE_INTEGER = 1;
    const TYPE_BOOL = 2;
    const TYPE_STRING = 3;
    const BLOCK_TYPE_TEXT = {
        0:"ミュートワード一致",
        1:"ハッシュタグ数超過",
        2:"スペース数超過",
        3:"ハッシュタグ行超過",
        4:"デフォルトアイコン",
        5:"認証済みアカウント",
        6:"オンラインスパムリスト一致",
        7:"インポートミュートリスト一致",
        8:"アカウント名スペース数超過",
        9:"ユーザー名のみ一致",
        10:"トレンドワード数超過(ポスト)",
        11:"トレンドワード数超過(ユーザー名)",
        12:"絵文字のみリプライ",
        13:"テキストなしリプライ",
        14:"ポスト本文の日本語比率が指定値以下",
        15:"同一ユーザーからのリプライ数超過",
        16:"プロフィール文の日本語比率が指定値以下",
        17:"プロフィールの文字数が指定値以下",
        18:"検索ワードにヒットしないポスト",
        19:"自動翻訳されたポスト",
        20:"アカウント名のみ一致",
        21:"ミュートワード一致（アカウント名）",
        22:"ミュートユーザー名一致"
    };
    const WORD_BLOCK_TYPE = {
        NONE: 0,
        BLOCKED: 1,
        EXCLUDE: 2
    };
    const CLASS_LINK_ICON = "gX5c7aMKHJte";
    const CLASS_LINK_TEXT = "38vLw0IMLBxf";
    const TREND_PATH = "/explore/tabs/trending";
    const TREND_VALID_MS = 60 * 60 * 1000;
    const OPTION_OVERLAY_ID = "xsf_opt_overlay";
    
    // 件数と一覧は同じ投稿IDの記録から生成し、画面外に移った投稿も保持する。
    const hiddenPosts = new Map();
    let hiddenListDirty = false;
    let pendingPostNumber = 0;
    let postClass_Hierarchy;
    let X_OPTION;
    let block_type;
    let observedUrl = "";
    let timelineUrl = "";
    let timelineRoot;
    let manual_spam_list;
    let safe_user_list = [];
    let cnt_x;
    let cnt_y;
    let cardLink_id_count = 0;
    const pendingCardUrls = new Map();
    const singleCardStates = new Map();
    let legacyCardRetry = null;
    let trend_save_flag = false;
    let trend_save_datetime = 0;
    let trend_word_list = [];
    let trend_data_enable = false;
    let postHiddenStop = false;
    let fromSearchStop = false;
    const countedReplyIds = new Set();
    const replyCounts = new Map();

    const x_update_type = {
        auto: 0,
        default: 1,
        update_2026_12: 2
    };
    const POST_SELECTOR_2026_12 = ['[role="article"][data-href*="/status/"]', 'li[data-index] [role="link"][data-href*="/status/"]' + 
                                    ':not([data-slot="embedded-tweet-frame"])' + ':has(> article)'].join(", ");
    const TREND_SELECTOR_2026_12 = '[role="link"][data-href*="/search?"]';

    let x_update_type_value = x_update_type.auto;

    function TwitterSearchBlockMain(){
        OptionLoad_run();
    }

    /**
     * オプション設定（STYLE_UPDATE_TYPE）に従って動作バージョンを決定し、決定後に処理を実行する
     * 自動判定の場合は画面の描画が進み判定できるようになるまで待機する
     * @param {*} cb 動作バージョン決定後に実行する処理
     */
    function UpdateTypeSet(cb) {
        let styleUpdateType = Number(X_OPTION.STYLE_UPDATE_TYPE);
        switch(styleUpdateType) {
            case x_update_type.default:
            case x_update_type.update_2026_12:
                x_update_type_value = styleUpdateType;
                break;
            default: {
                const detectedType = DetectUpdateType();
                if(detectedType == null) {
                    setTimeout(function() { UpdateTypeSet(cb); }, 100);
                    return;
                }
                x_update_type_value = detectedType;
                break;
            }
        }
        cb();
    }

    /**
     * 表示中の画面が旧デザインか2026年12月更新のデザインかを判定する
     * 文言やクラス名ではなく、アプリの外枠と投稿要素の構造で判定する
     * @returns 判定結果（x_update_type）、描画前で判定できない場合null
     */
    function DetectUpdateType() {
        // 新デザイン： body直下のアプリ外枠にdata-app-frameがある
        if(document.querySelector('[data-app-frame], ' + POST_SELECTOR_2026_12) != null) {
            return x_update_type.update_2026_12;
        }
        // 旧デザイン：は初期HTMLの時点から#react-rootを持つ
        if(document.querySelector('#react-root, article[data-testid="tweet"]') != null) {
            return x_update_type.default;
        }
        return null;
    }

    let targetNode;
    let observer;
    /**
     * フィルター処理の再実行が必要か判定する
     * @param {*} mutations 
     * @returns 必要（対象要素に更新がある場合）な場合true
     */
    function hasRelevantTweetMutation(mutations) {
        if (!Array.isArray(mutations) || mutations.length === 0) {
            return false;
        }

        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                // 投稿詳細ではカード表示がOFFでも、本文やリンク先が後から設定されることがある。
                const checkDetailLinks = X_OPTION.LINK_CLICK_URL_CHECK && isPostPage();
                const watchCards = X_OPTION.LINK_EMPHASIS || X_OPTION.LINK_CARD_URL_VIEW || checkDetailLinks;
                const selector = POST_SELECTOR_2026_12 + ", " + TREND_SELECTOR_2026_12 +
                    (watchCards ? ", " + CARD_SCOPE_2026_12 : "");
                return mutations.some(mutation => {
                    if(CARD_LINK_ATTRIBUTES.includes(mutation.attributeName)){
                        return watchCards && mutation.target.matches("a") && !!mutation.target.closest(CARD_SCOPE_2026_12);
                    }
                    const target = mutation.type === "characterData" ? mutation.target.parentElement : mutation.target;
                    if(target instanceof Element && target.closest(selector)){
                        return true;
                    }
                    return mutation.type === "childList" && Array.from(mutation.addedNodes).some(node =>
                        node instanceof Element && (node.matches(selector) || node.querySelector(selector))
                    );
                });
            }
            default:
                return hasRelevantTweetMutationDefault(mutations);
        }
    }

    /**
     * フィルター処理の再実行が必要か判定する（旧レイアウトのみで使用）
     * @param {*} mutations 
     * @returns 必要（対象要素に更新がある場合）な場合true
     */
    function hasRelevantTweetMutationDefault(mutations) {
        const tweetSelector = 'article[data-testid="tweet"]';
        const cardMediaSelector = 'div[data-testid="card.wrapper"]';
        const trendSelector = 'div[data-testid="trend"]';

        for (const mutation of mutations) {
            // 旧UIでは投稿IDやユーザー名のリンク先だけが後から確定することがある。
            if(mutation.attributeName === "href" && 1 < X_OPTION.REPLY_MULTI_COUNT_BORDER &&
                isPostPage(timelineUrl) && mutation.target.matches('article[data-testid="tweet"] a')) return true;
            if (mutation.type === "attributes" && mutation.target.matches("a")) {
                if(mutation.attributeName === "href" && mutation.target.matches('article[data-testid="tweet"] a[href*="/status/"]')) return true;
                if(mutation.target.closest(`${CARD_SLIDE_SELECTOR}, ${cardMediaSelector}, [data-testid="${LINK_IMG_STR}"]`)) return true;
            }
            if (mutation.type === "childList") {
                const target = mutation.target;
                if (
                    target instanceof Element &&
                    (
                        target.matches(tweetSelector) ||
                        target.closest(tweetSelector) != null ||
                        target.matches(cardMediaSelector) ||
                        target.closest(cardMediaSelector) != null ||
                        target.matches(trendSelector) ||
                        target.closest(trendSelector) != null

                    )
                ) {
                    return true;
                }

                for (const addedNode of mutation.addedNodes) {
                    if (!(addedNode instanceof Element)) {
                        continue;
                    }
                    if (
                        addedNode.matches(tweetSelector) ||
                        addedNode.querySelector(tweetSelector) != null ||
                        addedNode.matches(cardMediaSelector) ||
                        addedNode.querySelector(cardMediaSelector) != null ||
                        addedNode.matches(trendSelector) ||
                        addedNode.querySelector(trendSelector) != null
                    ) {
                        return true;
                    }
                }
            }

            if (mutation.type === "characterData") {
                const parentElement = mutation.target && mutation.target.parentElement;
                if (
                    parentElement instanceof Element &&
                    (
                        parentElement.closest(tweetSelector) != null ||
                        parentElement.closest(cardMediaSelector) != null ||
                        parentElement.closest(trendSelector) != null
                    )
                ) {
                    return true;
                }
            }
        }
        return false;
    }

    function HandleObserverMutations(mutations) {
        if (!hasRelevantTweetMutation(mutations)) {
            return;
        }
        MainLoopX();
    }

    function ResetObserver() {
        if(observer) {
            observer.disconnect();
            observer = null;
        }
        targetNode = null;
        timelineRoot = null;
    }

    /**
     * タイムラインの更新監視を開始する
     */
    function ObserverStart() {
        if(observer) {
            observer.disconnect();
            observer = null;
        }
        targetNode = getPostViewLine();
        if(targetNode == null || targetNode == undefined) {
            // 再試行は ObserverActive のタイマーに一本化する
            return;
        }
        // カードの要素が再利用され、リンク先やタイトルだけが変わる場合も監視する。
        const config = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: [...CARD_LINK_ATTRIBUTES] };
        if (x_update_type_value === x_update_type.update_2026_12) {
            config.attributeFilter.push("data-href", "aria-labelledby", "role", "lang");
        }
        observer = new MutationObserver(HandleObserverMutations);
        observer.observe(targetNode, config);
        // 新旧とも、監視開始前に描画済みの投稿も処理する。
        MainLoopX();
    }

    /**
     * タイムラインの更新監視が有効か確認し、必要に応じて再設定する
     */
    function ObserverActive() {
        // 手動指定を優先し、初期描画で誤判定した場合のみ実際の投稿に合わせる。
        if(Number(X_OPTION.STYLE_UPDATE_TYPE) === x_update_type.auto) {
            const modern = document.querySelector(POST_SELECTOR_2026_12);
            const legacy = document.querySelector('article[data-testid="tweet"]');
            if(!!modern !== !!legacy) {
                const next = modern ? x_update_type.update_2026_12 : x_update_type.default;
                if(next !== x_update_type_value) {
                    ResetObserver();
                    document.querySelectorAll('[' + DATA_XFILTER_HIDDEN + '="true"]').forEach(restoreFilteredPost);
                    postClass_Hierarchy = undefined;
                    x_update_type_value = next;
                }
            }
        }
        if(observer != null && observer != undefined) {
            const latestTargetNode = getPostViewLine();
            if(targetNode == null || !targetNode.isConnected || (latestTargetNode != null && latestTargetNode != targetNode)) {
                ResetObserver();
            }
        }
        if(observer == null || observer == undefined) {
            ObserverStart();
        } else if(observedUrl !== location.href || (trend_data_enable && !hasValidTrendData())){
            // 投稿の更新がなくても、URL変更やトレンドの期限切れを反映する。
            MainLoopX();
        }
        setTimeout(ObserverActive, 500);
    }

    function SafeListLoad(cb){
        chrome.storage.local.get(["XFILTER_OPTION_SAFE_USER"]).then((result) => {
            try{
                safe_user_list = JSON.parse(result.XFILTER_OPTION_SAFE_USER);
                if(safe_user_list == void 0 || safe_user_list == null){ safe_user_list = [];}
                for(let i=0;i<safe_user_list.length;i++){
                    if(safe_user_list[i].startsWith("@")){
                        safe_user_list[i] = safe_user_list[i].replace("@", "");
                    }
                }
                // 設定欄の空行と、描画途中で未取得のユーザー名を一致させない。
                safe_user_list = safe_user_list.filter(checkEmpty);
            } catch(e){
                safe_user_list = [];
            }
            if(cb != null){
                cb();
            }
        });
    }

    function SafeListSave(cb){
        let saveList = safe_user_list.filter(checkEmpty);
        chrome.storage.local.set({"XFILTER_OPTION_SAFE_USER": JSON.stringify(saveList)}).then((result) => {
            if(cb != null){
                cb();
            }
        });
    }

    function TrendDataLoad(result){
        try{
            const saved = JSON.parse(result.XFILTER_OPTION_TREND_SAVE || "[]");
            trend_word_list = Array.isArray(saved) ? saved : [];
        } catch(e){
            trend_word_list = [];
        }
        const savedAt = Number(result.XFILTER_OPTION_TREND_SAVE_DATETIME);
        trend_save_datetime = Number.isFinite(savedAt) ? savedAt : 0;
    }

    function checkEmpty(el) {
        return el !== undefined && el !== 0 && el !== null && el.trim() != "";
    }

    function OptionLoad_run(){
        SafeListLoad();
        // 描画済みのトレンドも初回判定で保存できるよう、設定と一緒に読み込む。
        chrome.storage.local.get([
            "XFILTER_OPTION", "XFILTER_OPTION_TREND_SAVE", "XFILTER_OPTION_TREND_SAVE_DATETIME"
        ]).then((result) => {
            let r;
            try{
                r = JSON.parse(result.XFILTER_OPTION);
            } catch(e){
                r = {};
            }
            if(r == void 0){r = {};}
            X_OPTION = {};
            X_OPTION.STYLE_UPDATE_TYPE = getOptionPram(r.STYLE_UPDATE_TYPE, x_update_type.auto, TYPE_INTEGER);
            X_OPTION.BLOCK_WORDS = getOptionPram(r.BLOCK_WORDS, [], TYPE_ARRAY);
            X_OPTION.MUTE_ACCOUNT_NAME = getOptionPram(r.MUTE_ACCOUNT_NAME, [], TYPE_ARRAY);
            X_OPTION.MUTE_USER_NAME = getOptionPram(r.MUTE_USER_NAME, [], TYPE_ARRAY);
            X_OPTION.EXCLUDE_WORDS = getOptionPram(r.EXCLUDE_WORDS, [], TYPE_ARRAY);
            X_OPTION.TAG_BORDER = getOptionPram(r.TAG_BORDER, 0, TYPE_INTEGER);
            X_OPTION.DEFAULT_ICON_BLOCK = getOptionPram(r.DEFAULT_ICON_BLOCK, false, TYPE_BOOL);
            X_OPTION.BLOCK_COUNT_VIEW = getOptionPram(r.BLOCK_COUNT_VIEW, true, TYPE_BOOL);
            X_OPTION.SPACE_BORDER = getOptionPram(r.SPACE_BORDER, 0, TYPE_INTEGER);
            X_OPTION.HIRA_KATA_COV = getOptionPram(r.HIRA_KATA_COV, true, TYPE_BOOL);
            X_OPTION.CASE_CONV = getOptionPram(r.CASE_CONV, false, TYPE_BOOL);
            X_OPTION.TARGET_URL = getOptionPram(r.TARGET_URL, TARGET_URL, TYPE_ARRAY);
            X_OPTION.URL_XT_CONVERT = getOptionPram(r.URL_XT_CONVERT, true, TYPE_BOOL);
            X_OPTION.REG_EXP = getOptionPram(r.REG_EXP, false, TYPE_BOOL);
            X_OPTION.DEFAULT_ICON_NAME = getOptionPram(r.DEFAULT_ICON_NAME, DEFAULT_ICON_NAME, TYPE_STRING);
            X_OPTION.TAG_START_BORDER = getOptionPram(r.TAG_START_BORDER, 0, TYPE_INTEGER);
            X_OPTION.ONLINE_UPDATE = false
            X_OPTION.LINK_EMPHASIS = getOptionPram(r.LINK_EMPHASIS, true, TYPE_BOOL);
            X_OPTION.POST_CLASS = getOptionPram(r.POST_CLASS, POST_CLASS, TYPE_ARRAY);
            X_OPTION.INSERT_DEFAULT_CLASS = getOptionPram(r.INSERT_DEFAULT_CLASS, true, TYPE_BOOL);
            X_OPTION.LINK_EMPHASIS_ALL = getOptionPram(r.LINK_EMPHASIS_ALL, true, TYPE_BOOL);
            X_OPTION.VERIFIED_HDN = getOptionPram(r.VERIFIED_HDN, false, TYPE_BOOL);
            X_OPTION.POST_CHECK_ALL = getOptionPram(r.POST_CHECK_ALL, false, TYPE_BOOL);
            X_OPTION.ONLINE_SPAM_LIST = false;
            X_OPTION.MANUAL_SPAM_LIST = getOptionPram(r.MANUAL_SPAM_LIST, false, TYPE_ARRAY);
            X_OPTION.ACCOUNTNAME_SPACE_BORDER = getOptionPram(r.ACCOUNTNAME_SPACE_BORDER, 0, TYPE_INTEGER);
            X_OPTION.SEARCH_HIT_USERNAME_BLOCK = getOptionPram(r.SEARCH_HIT_USERNAME_BLOCK, false, TYPE_BOOL);
            X_OPTION.SEARCH_HIT_ACCOUNTNAME_BLOCK = getOptionPram(r.SEARCH_HIT_ACCOUNTNAME_BLOCK, false, TYPE_BOOL);
            X_OPTION.LINK_CARD_URL_VIEW = getOptionPram(r.LINK_CARD_URL_VIEW, false, TYPE_BOOL);
            X_OPTION.LINK_CARD_URL_VIEW_ONELINE = getOptionPram(r.LINK_CARD_URL_VIEW_ONELINE, false, TYPE_BOOL);
            X_OPTION.LINK_CARD_MISMATCH_WARNING = getOptionPram(r.LINK_CARD_MISMATCH_WARNING, false, TYPE_BOOL);
            X_OPTION.LINK_CARD_URL_SAFE = getOptionPram(r.LINK_CARD_URL_SAFE, [], TYPE_ARRAY).filter(item => item !== "");
            X_OPTION.LINK_CARD_URL_VIEW_VIDEO_DISABLE = getOptionPram(r.LINK_CARD_URL_VIEW_VIDEO_DISABLE, true, TYPE_BOOL);
            X_OPTION.TREND_WORD_BORDER_TEXT = getOptionPram(r.TREND_WORD_BORDER_TEXT, 0, TYPE_INTEGER);
            X_OPTION.TREND_WORD_BORDER_NAME = getOptionPram(r.TREND_WORD_BORDER_NAME, 0, TYPE_INTEGER);
            X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB = getOptionPram(r.DEFAULT_SELECTED_FOLLOW_TAB, false, TYPE_BOOL);
            X_OPTION.LINK_CLICK_URL_CHECK = getOptionPram(r.LINK_CLICK_URL_CHECK, false, TYPE_BOOL);
            X_OPTION.FROM_SEARCH_HIDDEN_STOP = getOptionPram(r.FROM_SEARCH_HIDDEN_STOP, true, TYPE_BOOL);
            X_OPTION.SEARCH_OPTIONS_ENABLED = getOptionPram(r.SEARCH_OPTIONS_ENABLED, true, TYPE_BOOL);
            X_OPTION.REPLY_VERIFIED_HDN = getOptionPram(r.REPLY_VERIFIED_HDN, false, TYPE_BOOL);
            X_OPTION.REPLY_EMOJI_ONLY_HDN = getOptionPram(r.REPLY_EMOJI_ONLY_HDN, false, TYPE_BOOL);
            X_OPTION.REPLY_NO_TEXT_HDN = getOptionPram(r.REPLY_NO_TEXT_HDN, false, TYPE_BOOL);
            X_OPTION.REPLY_JPN_RATIO_HDN = getOptionPram(r.REPLY_JPN_RATIO_HDN, 0, TYPE_INTEGER);
            X_OPTION.REPLY_MULTI_COUNT_BORDER = getOptionPram(r.REPLY_MULTI_COUNT_BORDER, 0, TYPE_INTEGER);
            X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB_LATEST_SELECT = getOptionPram(r.DEFAULT_SELECTED_FOLLOW_TAB_LATEST_SELECT, false, TYPE_BOOL);
            X_OPTION.MUTE_WORD_LIST_HIDDEN = getOptionPram(r.MUTE_WORD_LIST_HIDDEN, false, TYPE_BOOL);
            X_OPTION.POST_CHECK_ACCOUNTNAME = getOptionPram(r.POST_CHECK_ACCOUNTNAME, false, TYPE_BOOL);
            X_OPTION.POST_CHECK_QUOTED = getOptionPram(r.POST_CHECK_QUOTED, false, TYPE_BOOL);
            X_OPTION.REPLY_MUTE_WORD_SETTINGS_APPLY = getOptionPram(r.REPLY_MUTE_WORD_SETTINGS_APPLY, false, TYPE_BOOL);
            X_OPTION.SEARCH_NO_HIT_BLOCK = getOptionPram(r.SEARCH_NO_HIT_BLOCK, false, TYPE_BOOL);
            X_OPTION.SEARCH_QUOTED_WORD_REQUIRED = getOptionPram(r.SEARCH_QUOTED_WORD_REQUIRED, false, TYPE_BOOL);
            X_OPTION.SEARCH_ALL_WORD_REQUIRED = getOptionPram(r.SEARCH_ALL_WORD_REQUIRED, false, TYPE_BOOL);
            X_OPTION.POST_TREE_NONBLOCK = getOptionPram(r.POST_TREE_NONBLOCK, false, TYPE_BOOL);
            X_OPTION.AUTO_TRANSLATION_POST_BLOCK = getOptionPram(r.AUTO_TRANSLATION_POST_BLOCK, false, TYPE_BOOL);
            X_OPTION.AUTO_TRANSLATION_POST_BLOCK_QUOTED_POST = getOptionPram(r.AUTO_TRANSLATION_POST_BLOCK_QUOTED_POST, false, TYPE_BOOL);
            X_OPTION.POST_TAP_NEW_TAB = getOptionPram(r.POST_TAP_NEW_TAB, false, TYPE_BOOL);
            X_OPTION.EXCLUDE_MY_POSTS = getOptionPram(r.EXCLUDE_MY_POSTS, "", TYPE_STRING);
            X_OPTION.OPTION_CHANGE_DIALOG_HIDDEN = getOptionPram(r.OPTION_CHANGE_DIALOG_HIDDEN, false, TYPE_BOOL);
            X_OPTION.ADD_MUTE_MENU = getOptionPram(r.ADD_MUTE_MENU, true, TYPE_BOOL);
            TrendDataLoad(result);

            if(X_OPTION.MANUAL_SPAM_LIST == void 0 || X_OPTION.MANUAL_SPAM_LIST == null || X_OPTION.MANUAL_SPAM_LIST.length == 0){
                X_OPTION.MANUAL_SPAM_LIST = [];
                manual_spam_list = [];
            } else {
                manual_spam_list = [];
                for(let i=0;i<X_OPTION.MANUAL_SPAM_LIST.length;i++){
                    if(X_OPTION.MANUAL_SPAM_LIST[i] != void 0 && X_OPTION.MANUAL_SPAM_LIST[i] != null && X_OPTION.MANUAL_SPAM_LIST[i].trim() != ""){
                        manual_spam_list.push(X_OPTION.MANUAL_SPAM_LIST[i].replace("@", ""));
                    }
                }
            }

            if(X_OPTION.MUTE_USER_NAME == void 0 || X_OPTION.MUTE_USER_NAME == null || X_OPTION.MUTE_USER_NAME.length == 0){
                X_OPTION.MUTE_USER_NAME = [];
            } else {
                for(let i=0;i<X_OPTION.MUTE_USER_NAME.length;i++){
                    if(X_OPTION.MUTE_USER_NAME[i] != void 0 && X_OPTION.MUTE_USER_NAME[i] != null && X_OPTION.MUTE_USER_NAME[i].trim() != ""){
                        X_OPTION.MUTE_USER_NAME[i] = X_OPTION.MUTE_USER_NAME[i].replace("@", "");
                    }
                }
            }

            UpdateTypeSet(function(){
                chrome.storage.local.get(["XFILTER_ON_CLASS"]).then((result) => {
                    let c;
                    try{
                        if(result.XFILTER_ON_CLASS != void 0){
                            c = JSON.parse(result.XFILTER_ON_CLASS);
                        } else {
                            c = {};
                        }
                    } catch(e){
                        console.warn(e);
                        c = {};
                    }
                    X_OPTION.POST_CLASS = getOptionPram(c, X_OPTION.POST_CLASS, TYPE_ARRAY);
                    ObserverActive();
                    if(!observer && x_update_type_value === x_update_type.default) MainLoopX();
                });
                FollowTabCheck();
            });
            if(X_OPTION.SEARCH_OPTIONS_ENABLED && typeof InitSearchOptions === "function"){
                InitSearchOptions();
            }
        });
    }

    function getOptionPram(opt, defaultValue, type){
        if(opt == void 0 || opt == null)return defaultValue;
        switch(type){
            case TYPE_ARRAY:
                if(Array.isArray(opt)){ return opt; }
            break;
            case TYPE_INTEGER:
                if(Number.isInteger(Number(opt))){ return opt; }
            break;
            case TYPE_BOOL:
                if(typeof opt === "boolean"){ return opt; }
            break;
            case TYPE_STRING:
                if(typeof opt === "string"){ return opt; }
            break;
        }
        return defaultValue;
    }
    
    function isComposePage() {
        return /^\/compose(?:\/|$)/.test(location.pathname);
    }

    // 投稿・返信やメディアを重ねて開いても、背面のタイムラインのURLで
    // ミュート判定と集計を続ける。直リンクや監視対象の入れ替え時は引き継がない。
    function updateTimelineUrl(){
        observedUrl = location.href;
        const overlay = isComposePage() ||
            /^\/(?:[^/]+|i\/web)\/status(?:es)?\/\d+\/(?:photo|video)\/\d+\/?$/.test(location.pathname);
        if(overlay && timelineRoot?.isConnected && timelineRoot === targetNode) return;

        timelineRoot = targetNode;
        if(timelineUrl !== observedUrl){
            timelineUrl = observedUrl;
            postBlockCounterReset();
        }
    }

    let activeUrl;
    function MainLoopX(){
        updateTimelineUrl();
        activeUrl = FilterActiveCheck();

        FollowTabCheck();

        UpdateTrendState();

        const filterPosts = activeUrl || isPostPageOptionActive();
        const showCount = filterPosts && X_OPTION.BLOCK_COUNT_VIEW;
        fromSearchStop = X_OPTION.FROM_SEARCH_HIDDEN_STOP && isSearchPage() && isFromSearch();

        const postList = getPostList();
        if(!postHiddenStop && 1 < X_OPTION.REPLY_MULTI_COUNT_BORDER && isPostPage(timelineUrl)){
            collectReplyCounts(postList);
        }
        AddExtensionMuteMenu();
        const blockedIds = new Set();
        const releasedIds = new Set();
        for(let i=0;i<postList.length;i++){
            const post = postList[i];
            const container = getPostParent(post, postClass_Hierarchy[1]);
            if(!container) continue;
            const previousId = container.dataset.xsfHiddenPostId;
            const postId = getPostId(post);
            // 旧UIでは本文より遅れて投稿IDが付く場合がある。確定時に仮の記録を置き換える。
            if(previousId && postId && previousId !== postId){
                if(previousId.startsWith("pending-")) releasedIds.add(previousId);
                restoreFilteredPost(container);
            }
            if(!postHiddenStop && filterPosts && PostBlockCheck(post)){
                const id = postId || previousId || "pending-" + (++pendingPostNumber);
                blockedIds.add(id);
                PostBlock(post, container, id);
            } else {
                // 同じIDでも、遅れて届いた本文で判定結果が変わることがある。
                const id = postId || previousId;
                if(hiddenPosts.has(id) && !isDialog(post)) releasedIds.add(id);
                restoreFilteredPost(container);
                if(activeUrl || X_OPTION.LINK_EMPHASIS_ALL){
                    AddLinkClickListener(post);
                    if(X_OPTION.POST_TAP_NEW_TAB){
                        postTapNewWindow(post);
                    }
                }
            }
        }
        // 同じ投稿が複数箇所にある場合は、まだミュート中の表示があれば記録を残す。
        for(const id of releasedIds){
            if(!blockedIds.has(id)) removeHiddenPost(id);
        }
        BlockCount();
        const counter = document.getElementById("x9uVvQH");
        if(counter) counter.style.display = showCount ? "block" : "none";

        if(activeUrl || X_OPTION.LINK_EMPHASIS_ALL) {
            // 詳細画面の投稿本体はdata-hrefがなく、ミュート対象の投稿一覧には含まれない。
            if(x_update_type_value === x_update_type.update_2026_12 && X_OPTION.LINK_CLICK_URL_CHECK && isPostPage()) {
                for(const article of document.querySelectorAll("main article")) {
                    if(!article.closest(POST_SELECTOR_2026_12)) AddLinkClickListener(article);
                }
            }
            if(X_OPTION.LINK_EMPHASIS || X_OPTION.LINK_CARD_URL_VIEW) {
                CardLinkEmphasis();
            }
        } else {
            // SPA遷移で対象外の画面に移ったら、前のカードと保留中の表示処理を切り離す。
            for(const card of singleCardStates.keys()) clearSingleCard(card);
        }
    }

    /**
     * 取得出来たポストを配列として返します
     * @returns ポストの配列
     */
    function getPostList() {
        let postList = [];
        switch(x_update_type_value){
            case x_update_type.update_2026_12: {
                postList = Array.from(document.querySelectorAll(POST_SELECTOR_2026_12));
                postClass_Hierarchy = [POST_SELECTOR_2026_12, 0, "div"];
                break;
            }
            default:
                if(postClass_Hierarchy == null || postClass_Hierarchy == void 0){
                    postClass_Hierarchy = getPostClass();
                }
                if(postClass_Hierarchy == void 0){
                    return postList;
                }
                if(postClass_Hierarchy[0] == TWEET_DATA){
                    postList = [];
                    let allDiv = document.getElementsByTagName("article");
                    for(let i=0;i<allDiv.length;i++){
                        if(allDiv[i].dataset.testid == TWEET_DATA){
                            postList.push(allDiv[i]);
                        }
                    }
                } else {
                    postList = document.getElementsByClassName(postClass_Hierarchy[0]);
                }
                break;
        }
        return postList;
    }

    /**
     * リンクカードのURLを取得し表示する。ドメインが異なっている場合警告も表示します
     */
    function CardLinkEmphasis(){
        const cards = new Map();
        if(x_update_type_value === x_update_type.update_2026_12){
            // 投稿詳細では添付欄のIDがなく、カードに直接URLが使われることもある。
            for(const slide of document.querySelectorAll(`${CARD_SCOPE_2026_12} :is(${CARD_SLIDE_SELECTOR})`)){
                updateCardSlide(slide);
            }
            for(const link of document.querySelectorAll(`${CARD_SCOPE_2026_12} a:is([href^="https://"], [href^="http://"]):has(img, video)`)){
                if(link.closest(CARD_SLIDE_SELECTOR)) continue;
                const domain = getDisplayDomain(link);
                if(domain) cards.set(link, {domain, link});
            }
        } else {
            for(const container of document.querySelectorAll(`div[data-testid="${LINK_IMG_STR}"]`)){
                const slides = container.querySelectorAll(CARD_SLIDE_SELECTOR);
                for(const slide of slides){
                    updateCardSlide(slide);
                }
                if(!slides.length){
                    const link = container.querySelector('a[aria-label*="."]') || container.querySelector("a[href]");
                    if(link?.href) cards.set(container, {domain: getDomainFromText(link.ariaLabel) || "", link});
                }
            }
        }

        // リンクや画像が一時的に消えた場合も、別の要素に付けたURLまで取り除く。
        for(const card of singleCardStates.keys()){
            if(!cards.has(card)) clearSingleCard(card);
        }
        for(const [card, {domain, link}] of cards){
            showSingleCard(card, domain, link);
        }
    }

    // 再判定時に拡張機能自身が追加した見出しやURLを元の文言に含めない。
    function getCardSourceText(node){
        if(!node) return "";
        const added = ".XGarIO3t, [data-cardlinkurl]";
        if(!node.querySelector(added)) return node.textContent;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let text = "";
        for(let part = walker.nextNode(); part; part = walker.nextNode()){
            if(!part.parentElement.closest(added)) text += part.textContent;
        }
        return text;
    }

    // 旧UIのaria-labelにはタイトルの前に表示ドメインが付く。
    function getCardTitle(link, domain){
        if(!link) return "";
        const title = getCardSourceText(link).trim() || link.title.trim() || link.ariaLabel?.trim() || "";
        if(!domain || !title.toLowerCase().startsWith(domain.toLowerCase())) return title;
        const rest = title.slice(domain.length);
        if(rest && !/^[\s｜|]/.test(rest)) return title;
        return rest.replace(/^\s*[｜|]?\s*/, "");
    }

    function clearSingleCard(card){
        const previous = singleCardStates.get(card);
        previous?.header?.remove();
        previous?.urlSpan?.remove();
        singleCardStates.delete(card);
    }

    function showSingleCard(card, domain, link){
        const video = isVideoCard(card);
        if(video === null || (video && X_OPTION.LINK_CARD_URL_VIEW_VIDEO_DISABLE)){
            clearSingleCard(card);
            return;
        }

        const url = link.href;
        const title = X_OPTION.LINK_EMPHASIS ? getCardTitle(link, domain) : "";
        const label = X_OPTION.LINK_CARD_URL_VIEW ? getCardLink(card) : null;
        const previous = singleCardStates.get(card);
        if(previous && previous.link === link && previous.url === url && previous.domain === domain &&
           previous.title === title && previous.label === label &&
           (!previous.header || previous.header.parentNode === card) &&
           (!previous.urlSpan || label.contains(previous.urlSpan))) return;

        clearSingleCard(card);
        const state = {link, url, title, domain, label};
        singleCardStates.set(card, state);
        if(X_OPTION.LINK_EMPHASIS) state.header = appendCardHeader(card, title);
        if(!label) return;

        function showUrl(resultUrl){
            // 同じDOMでも、問い合わせ中に別のカードへ切り替わった場合は古い応答を破棄する。
            if(singleCardStates.get(card) !== state || link.href !== url || getCardLink(card) !== label) return;
            state.resultUrl = resultUrl;
            state.urlSpan = appendCardUrl(card, domain, resultUrl, label);
        }
        if(previous?.url === url && previous.resultUrl) showUrl(previous.resultUrl);
        else resolveCardUrl(url, showUrl);
    }

    // カルーセル下部のリンクは全カードで共通。各スライド内のリンクを使い、
    // 旧UIで後から読み込まれるスライドは中身が追加された時点で処理する。
    function updateCardSlide(slide){
        const link = slide.querySelector('a[href^="https://"], a[href^="http://"]');
        let info = slide.querySelector(":scope > .xsf-card-slide-info");
        if(!link || (X_OPTION.LINK_CARD_URL_VIEW_VIDEO_DISABLE && slide.querySelector('video, [data-testid="videoComponent"]'))){
            info?.remove();
            return;
        }

        const domain = getDomainFromText(link.ariaLabel) ||
            (link.hostname === "t.co" ? getDisplayDomain(link) : link.hostname);
        const title = getCardTitle(link, domain);
        if(info && info.dataset.xsfUrl === link.href && info.dataset.domain === (domain || "") && info.dataset.title === title){
            return;
        }
        info?.remove();
        info = document.createElement("div");
        info.className = "xsf-card-slide-info";
        info.dataset.xsfUrl = link.href;
        info.dataset.domain = domain || "";
        info.dataset.title = title;
        info.style.cssText = "position:absolute;inset:0;pointer-events:none;";
        if(getComputedStyle(slide).position === "static") slide.style.position = "relative";
        slide.appendChild(info);
        if(X_OPTION.LINK_EMPHASIS){
            appendCardHeader(info, title, X_OPTION.LINK_CARD_URL_VIEW);
        }
        if(X_OPTION.LINK_CARD_URL_VIEW){
            resolveCardUrl(link.href, resultUrl => appendCardUrl(info, domain, resultUrl));
        }
    }

    function appendCardHeader(card, label, withSlideUrl = false){
        const createNode = document.createElement("div");
        const iconSpan = document.createElement("span");
        iconSpan.className = CLASS_LINK_ICON;
        iconSpan.textContent = "🔗";
        iconSpan.style.fontSize = "2rem";
        iconSpan.style.width = "3rem";
        iconSpan.style.textAlign = "center";
        iconSpan.style.flexShrink = "0";
        iconSpan.style.lineHeight = "1";
        iconSpan.style.alignSelf = "stretch";
        iconSpan.style.display = "flex";
        iconSpan.style.alignItems = "center";
        iconSpan.style.justifyContent = "center";

        const textSpan = document.createElement("span");
        textSpan.className = CLASS_LINK_TEXT;
        textSpan.textContent = label;
        textSpan.style.flex = "1";
        textSpan.style.minWidth = "0";
        textSpan.style.padding = "0 0.2rem";
        textSpan.style.fontSize = "0.85rem";
        textSpan.style.fontWeight = "bold";
        textSpan.style.lineHeight = "1.3";
        textSpan.style.overflow = "hidden";
        textSpan.style.color = "#000";

        createNode.className = "XGarIO3t";
        createNode.style.backgroundColor = "rgba(245,245,245,0.9)";
        createNode.style.position = "absolute";
        createNode.style.width = "100%";
        createNode.style.top = "0";
        createNode.style.left = "0";
        createNode.style.textAlign = "left";
        createNode.style.pointerEvents = "none";
        createNode.style.alignItems = "center";
        createNode.style.boxSizing = "border-box";
        createNode.style.lineHeight = "normal";

        // カード上部は合計2行まで。URLを併記する場合は各1行に収める。
        if(withSlideUrl){
            createNode.style.display = "grid";
            createNode.style.gridTemplateColumns = "3rem minmax(0, 1fr)";
            createNode.style.gridTemplateRows = "max-content minmax(0, 1fr)";
            createNode.style.height = "2.6rem";
            iconSpan.style.gridRow = "1 / span 2";
            textSpan.style.gridColumn = "2";
            textSpan.style.paddingTop = "0.16rem";
            textSpan.style.whiteSpace = "nowrap";
            textSpan.style.textOverflow = "ellipsis";
        } else {
            createNode.style.display = "flex";
            createNode.style.height = "3rem";
            textSpan.style.display = "-webkit-box";
            textSpan.style.setProperty("-webkit-box-orient", "vertical");
            textSpan.style.setProperty("-webkit-line-clamp", "2");
            textSpan.style.whiteSpace = "normal";
            textSpan.style.overflowWrap = "anywhere";
        }

        createNode.appendChild(iconSpan);
        createNode.appendChild(textSpan);
        card.appendChild(createNode);
        return createNode;
    }

    function getCardDomain(post) {
        let aList = post.getElementsByTagName("div");
        for (const item of aList) {
            if(item.dataset.testid !== void 0 && item.dataset.testid !== LINK_IMG_STR){
                return item;
            }
        }
        return null;
    }

    function getCardDomainUrl(card) {
        let aList = card.parentElement.parentElement.getElementsByTagName("a");
        for(const item of aList){
            if(item.ariaLabel !== void 0 && item.ariaLabel.includes(".")){
                return getDomainFromText(item.ariaLabel);
            }
        }
        return null;
    }

    /**
     * リンクカードのURL要素（aタグ）を取得します
     * @param {*} card リンクカードの情報
     * @returns 
     */
    function getCardLink(card) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                // 画像の直後にある同じURLの表示ドメインを優先する。
                const label = card.nextElementSibling;
                if(label?.matches("a[href]") && label.href === card.href && !label.querySelector("img, video")){
                    return label;
                }
                const attachments = card.closest('[id$="-attachments"]');
                if(!attachments){ return null; }
                for(const link of attachments.querySelectorAll('a[href]')){
                    if(link.href === card.href && !link.querySelector("img, video")){
                        return link;
                    }
                }
                return null;
            }
            default:
                let aList = card.parentElement.parentElement.getElementsByTagName("a");
                for(const item of aList){
                    if((item.ariaLabel == void 0 || item.ariaLabel.trim() == "" || !item.ariaLabel.includes(".")) && item.href.startsWith("http")){
                        return item;
                    }
                }
                return null;
        }
    }

    function getNodeText(node) {
        if (!node) {
            return "";
        }
        let text = "";
        for (let i = 0; i < node.childNodes.length; i++) {
            if (node.childNodes[i].nodeType === Node.TEXT_NODE) {
                text += node.childNodes[i].nodeValue;
            }
        }
        return text;
    }

    // 通常カードではドメイン表示のリンクに、スライドでは専用の見出しに追加する。
    function appendCardUrl(card, domain, resultUrl, link = null){
        const isSlide = !link;
        if(!resultUrl || !card.isConnected) return;
        let target;

        const urlSpan = document.createElement("span");
        urlSpan.id = "cHXCcZlv_" + (++cardLink_id_count);
        urlSpan.setAttribute("data-cardLinkUrl", resultUrl);
        urlSpan.textContent = "（URL：" + resultUrl + "）";
        if(isSlide){
            target = card.querySelector(".XGarIO3t") || card;
            urlSpan.style.cssText = "display:block;pointer-events:auto;cursor:pointer;" +
                "color:#000;font-size:0.85rem;line-height:1.3;text-align:left;min-width:0;";
            if(target === card){
                urlSpan.style.backgroundColor = "rgba(245,245,245,0.9)";
            } else {
                urlSpan.style.gridColumn = "2";
                urlSpan.style.alignSelf = "stretch";
                urlSpan.style.padding = "0 0.2rem";
            }
        } else {
            // 新UIはリンク内のdiv、旧UIはリンク自体にドメインと文字サイズが設定されている。
            target = link.querySelector(":scope > div") || link;
            urlSpan.style.fontSize = "inherit";
            urlSpan.style.lineHeight = "inherit";
            // X側の1行制限を解除し、ドメインとURLをまとめて折り返す。
            target.style.display = "block";
            target.style.setProperty("-webkit-line-clamp", "unset");
            target.style.whiteSpace = "normal";
            target.style.overflowWrap = "anywhere";
        }
        urlSpan.title = resultUrl;
        if(X_OPTION.LINK_CARD_MISMATCH_WARNING && domain && !X_OPTION.LINK_CARD_URL_SAFE.includes(getDomain(resultUrl)) && getDomain(resultUrl) !== getDomain(domain)){
            urlSpan.style.color = "red";
            urlSpan.style.fontWeight = "bold";
            const icon = card.getElementsByClassName(CLASS_LINK_ICON)[0];
            if(icon){
                icon.textContent = "⚠";
                icon.style.backgroundColor = "#eeff00";
                icon.style.color = "red";
            }
        }
        target.appendChild(urlSpan);
        urlSpan.addEventListener("click", function(ev){
            ev.stopPropagation();
            ev.preventDefault();
            if(window.confirm("【X検索ミュートツール】\n以下URLをコピーしますか？\n" + resultUrl)){
                navigator.clipboard.writeText(resultUrl)
                .then(() => alert("コピーしました"))
                .catch(() => alert("コピーできませんでした"));
            }
        }, false);
        // 上部のURLは常に1行。カード下のURLにのみ省略設定を適用する。
        if(isSlide || X_OPTION.LINK_CARD_URL_VIEW_ONELINE){
            const line = isSlide ? urlSpan : target;
            line.style.whiteSpace = "nowrap";
            line.style.overflow = "hidden";
            line.style.textOverflow = "ellipsis";
        }
        return urlSpan;
    }

    function resolveCardUrl(url, showUrl){
        if(!url.startsWith("https://t.co/")){
            showUrl(url);
            return;
        }
        // 同じ短縮URLの問い合わせだけを共有し、表示や警告はカードごとに行う
        if(pendingCardUrls.has(url)){
            pendingCardUrls.get(url).push(showUrl);
            return;
        }
        const callbacks = [showUrl];
        pendingCardUrls.set(url, callbacks);
        chrome.runtime.sendMessage({type:"getUrl_tco", url}, function(response){
            pendingCardUrls.delete(url);
            if(chrome.runtime.lastError || !response) return;
            let resultUrl;
            if(response.statusCode === 0) resultUrl = refreshUrl(response.htmlStr);
            if(response.statusCode === 10) resultUrl = response.urlStr;
            for(const callback of callbacks) callback(resultUrl);
        });
    }

    function LinkClickCheck(linkElement, event){
        let href = linkElement.href;
        if(!href || !href.startsWith("http")){
            return true;
        }
        
        if(!href.includes("t.co")){
            return true;
        }

        let displayText = getDisplayDomain(linkElement);

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        
        let responseReceived = false;
        let userChoice = null;
        let loadingDialogId = 'ndRmlbG_ld_' + Date.now();
        
        // 1秒後にローディングダイアログを表示
        let timeoutTimer = setTimeout(function(){
            if(!responseReceived){
                showLoadingDialog(href, loadingDialogId, function(choice){
                    userChoice = choice;
                    if(choice === 'proceed'){
                        // ユーザーが「このまま遷移」を選択
                        window.open(href, '_blank');
                    }
                    // キャンセルの場合は何もしない
                });
            }
        }, 1000);
        
        chrome.runtime.sendMessage({
            type:"getUrl_tco",
            url: href
        },
        function (response) {
            responseReceived = true;
            clearTimeout(timeoutTimer);
            
            // ローディングダイアログが表示されている場合は閉じる
            let loadingDialog = document.getElementById(loadingDialogId);
            if(loadingDialog){
                loadingDialog.remove();
            }
            
            // ユーザーが既に選択していた場合は処理しない
            if(userChoice !== null){
                return;
            }

            if(!response || chrome.runtime.lastError || (response.statusCode !== 0 && response.statusCode !== 10)){
                showErrorDialog(href, function(shouldProceed){
                    if(shouldProceed){
                        window.open(href, '_blank');
                    }
                });
                return;
            }
            
            let resultUrl = href;
            if(response.statusCode == 0){
                resultUrl = refreshUrl(response.htmlStr);
            } else if(response.statusCode == 10){
                resultUrl = response.urlStr;
            } else {
                resultUrl = null;
            }
            
            let isWarning = false;
            
            // 表示テキストのドメインと実際の遷移先のドメインを比較
            if(X_OPTION.LINK_CARD_URL_SAFE && X_OPTION.LINK_CARD_URL_SAFE.includes(getDomain(resultUrl))){
                isWarning = false;
            } else if(displayText && getDomain(resultUrl) != getDomain(displayText)){
                isWarning = true;
            }
            
            if(isWarning){
                showCustomConfirmDialog(displayText, resultUrl, function(isConfirmed, addToSafelist){
                    if(isConfirmed){
                        if(addToSafelist){
                            addDomainToSafelist(getDomain(resultUrl));
                        }
                        if(resultUrl !== null) {
                            window.open(resultUrl, '_blank');
                        }
                    }
                });
            } else {
                if(resultUrl !== null) {
                    window.open(resultUrl, '_blank');
                }
            }
        });
        return false;
    }

    function showErrorDialog(href, callback){
        let existingDialog = document.getElementById('ndRmlbG_ed');
        if(existingDialog){
            existingDialog.remove();
        }

        let dialogOverlay = document.createElement('div');
        dialogOverlay.id = 'ndRmlbG_ed';
        dialogOverlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.35);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
        `;

        let dialogBox = document.createElement('div');
        dialogBox.style.cssText = `
            background: #fffaf3;
            border: 2px solid #f6c97f;
            border-radius: 16px;
            box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
            max-width: 500px;
            width: 90%;
            padding: 24px;
        `;

        let titleEl = document.createElement('h2');
        titleEl.textContent = '【X検索ミュートツール】';
        titleEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: #0f1419;
        `;

        let messageEl = document.createElement('p');
        messageEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 14px;
            color: #b45309;
            line-height: 1.5;
            display: flex;
            align-items: center;
            gap: 8px;
        `;
        let errorIcon = document.createElement('span');
        errorIcon.textContent = '⚠️';
        errorIcon.style.fontSize = '20px';
        let errorText = document.createElement('span');
        errorText.textContent = 'リンク先の確認に失敗しました。';
        messageEl.appendChild(errorIcon);
        messageEl.appendChild(errorText);

        let detailEl = document.createElement('p');
        detailEl.textContent = 'オフラインまたは通信エラーのため、移動先URLを確認できませんでした。';
        detailEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 13px;
            color: #536471;
            line-height: 1.5;
        `;

        let urlInfoEl = document.createElement('div');
        urlInfoEl.style.cssText = `
            background: #f7f9fa;
            border-radius: 12px;
            padding: 12px;
            margin: 0 0 16px 0;
            font-size: 13px;
            color: #0f1419;
            word-break: break-all;
        `;
        let urlTitle = document.createElement('strong');
        urlTitle.textContent = '移動先:';
        let urlBr = document.createElement('br');
        let urlSpan = document.createElement('span');
        urlSpan.style.color = '#536471';
        urlSpan.textContent = href;
        urlInfoEl.appendChild(urlTitle);
        urlInfoEl.appendChild(urlBr);
        urlInfoEl.appendChild(urlSpan);

        let buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = `
            display: flex;
            gap: 12px;
            justify-content: flex-end;
        `;

        let cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'キャンセル';
        cancelBtn.style.cssText = `
            padding: 10px 20px;
            border: 1px solid #cfd9de;
            background: white;
            color: #0f1419;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: background 0.2s;
        `;
        cancelBtn.onmouseover = function(){
            this.style.background = '#f7f9fa';
        };
        cancelBtn.onmouseout = function(){
            this.style.background = 'white';
        };
        cancelBtn.onclick = function(){
            dialogOverlay.remove();
            callback(false);
        };

        let proceedBtn = document.createElement('button');
        proceedBtn.textContent = 'このまま移動';
        proceedBtn.style.cssText = `
            padding: 10px 20px;
            border: none;
            background: #ef4444;
            color: white;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s;
        `;
        proceedBtn.onmouseover = function(){
            this.style.background = '#dc2626';
        };
        proceedBtn.onmouseout = function(){
            this.style.background = '#ef4444';
        };
        proceedBtn.onclick = function(){
            dialogOverlay.remove();
            callback(true);
        };

        buttonContainer.appendChild(cancelBtn);
        buttonContainer.appendChild(proceedBtn);

        dialogBox.appendChild(titleEl);
        dialogBox.appendChild(messageEl);
        dialogBox.appendChild(detailEl);
        dialogBox.appendChild(urlInfoEl);
        dialogBox.appendChild(buttonContainer);

        dialogOverlay.appendChild(dialogBox);
        document.body.appendChild(dialogOverlay);

        // Escキーでキャンセル
        let escapeHandler = function(e){
            if(e.key === 'Escape'){
                document.removeEventListener('keydown', escapeHandler);
                dialogOverlay.removeEventListener('click', overlayClickHandler);
                let dialog = document.getElementById('ndRmlbG_ed');
                if(dialog){
                    dialog.remove();
                    callback(false);
                }
            }
        };
        document.addEventListener('keydown', escapeHandler);

        // オーバーレイクリックでキャンセル
        let overlayClickHandler = function(e){
            if(e.target === dialogOverlay){
                document.removeEventListener('keydown', escapeHandler);
                dialogOverlay.removeEventListener('click', overlayClickHandler);
                dialogOverlay.remove();
                callback(false);
            }
        };
        dialogOverlay.addEventListener('click', overlayClickHandler);
    }

    function showLoadingDialog(href, dialogId, callback){
        let existingDialog = document.getElementById(dialogId);
        if(existingDialog){
            existingDialog.remove();
        }

        let dialogOverlay = document.createElement('div');
        dialogOverlay.id = dialogId;
        dialogOverlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.35);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
        `;

        let dialogBox = document.createElement('div');
        dialogBox.style.cssText = `
            background: #ffffff;
            border: 2px solid #1d9bf0;
            border-radius: 16px;
            box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
            max-width: 500px;
            width: 90%;
            padding: 24px;
        `;

        let titleEl = document.createElement('h2');
        titleEl.textContent = '【X検索ミュートツール】';
        titleEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: #0f1419;
        `;

        let messageEl = document.createElement('p');
        messageEl.textContent = 'リンク先を確認しています...';
        messageEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 14px;
            color: #536471;
            line-height: 1.5;
        `;

        let loadingEl = document.createElement('div');
        loadingEl.style.cssText = `
            text-align: center;
            margin: 16px 0;
            font-size: 24px;
        `;
        loadingEl.textContent = '⏳';

        let urlInfoEl = document.createElement('div');
        urlInfoEl.style.cssText = `
            background: #f7f9fa;
            border-radius: 12px;
            padding: 12px;
            margin: 0 0 16px 0;
            font-size: 13px;
            color: #0f1419;
            word-break: break-all;
        `;
        let urlTitle = document.createElement('strong');
        urlTitle.textContent = 'URL:';
        let urlBr = document.createElement('br');
        let urlSpan = document.createElement('span');
        urlSpan.style.color = '#536471';
        urlSpan.textContent = href;
        urlInfoEl.appendChild(urlTitle);
        urlInfoEl.appendChild(urlBr);
        urlInfoEl.appendChild(urlSpan);

        let buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = `
            display: flex;
            gap: 12px;
            justify-content: flex-end;
        `;

        let cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'キャンセル';
        cancelBtn.style.cssText = `
            padding: 10px 20px;
            border: 1px solid #cfd9de;
            background: white;
            color: #0f1419;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: background 0.2s;
        `;
        cancelBtn.onmouseover = function(){
            this.style.background = '#f7f9fa';
        };
        cancelBtn.onmouseout = function(){
            this.style.background = 'white';
        };
        cancelBtn.onclick = function(){
            dialogOverlay.remove();
            callback('cancel');
        };

        let proceedBtn = document.createElement('button');
        proceedBtn.textContent = 'このまま移動';
        proceedBtn.style.cssText = `
            padding: 10px 20px;
            border: none;
            background: #1d9bf0;
            color: white;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s;
        `;
        proceedBtn.onmouseover = function(){
            this.style.background = '#1a8cd8';
        };
        proceedBtn.onmouseout = function(){
            this.style.background = '#1d9bf0';
        };
        proceedBtn.onclick = function(){
            dialogOverlay.remove();
            callback('proceed');
        };

        buttonContainer.appendChild(cancelBtn);
        buttonContainer.appendChild(proceedBtn);

        dialogBox.appendChild(titleEl);
        dialogBox.appendChild(messageEl);
        dialogBox.appendChild(loadingEl);
        dialogBox.appendChild(urlInfoEl);
        dialogBox.appendChild(buttonContainer);

        dialogOverlay.appendChild(dialogBox);
        document.body.appendChild(dialogOverlay);

        // Escキーでキャンセル
        let escapeHandler = function(e){
            if(e.key === 'Escape'){
                document.removeEventListener('keydown', escapeHandler);
                let dialog = document.getElementById(dialogId);
                if(dialog){
                    dialog.remove();
                    callback('cancel');
                }
            }
        };
        document.addEventListener('keydown', escapeHandler);
    }

    function refreshUrl(htmlStr){
        let parser = new DOMParser();
        let doc = parser.parseFromString(htmlStr, 'text/html');
        let metaTag = doc.head ? doc.head.querySelector('meta[http-equiv="refresh"]') : null;
        if (!metaTag) return null;
        let content = metaTag.getAttribute("content");
        if (!content) return null;
        let match = content.match(/url\s*=\s*(.+)/i);
        if (match && match[1]) {
            return match[1].trim();
        }
        return null;
    }

    /* URLからドメイン部分を取得 */
    function getDomain(url){
        if(!url){ return null; }
        const match = url.match(/^(?:https?:\/\/)?(?:www.)?([^/]+)/i);
        return (match && match[1]) ? match[1] : null;
    }

    /* テキストの中からドメイン部分を取得 */
    /* こちらはURLではなく、テキストからドメインを抽出する関数（例：ああgoogle.comいい → google.com） */
    function getDomainFromText(text){
        if(!text || typeof text !== 'string'){
            return null;
        }
        
        text = text.trim();
        if(text === ''){
            return null;
        }
        
        const domainPattern = /(?:^|[^a-zA-Z0-9-])([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+)(?:[^a-zA-Z0-9-]|$)/g;
        
        let matches = [];
        let match;
        
        while((match = domainPattern.exec(text)) !== null){
            let domain = match[1];
            let parts = domain.split('.');
            let tld = parts[parts.length - 1];
            if(tld.length >= 2){
                matches.push(domain);
            }
        }
        
        if(matches.length > 0){
            return matches[0];
        }
        
        let words = text.split(/\s+/);
        for(let word of words){
            if(word.includes('.') && isDomainText(word)){
                return word;
            }
        }
        
        return null;
    }
    
    /**
     * カードに表示されているドメイン文字列を取得します
     * @param {*} linkElement リンク要素
     * @returns {string|null} カードに表示されているドメイン文字列、取得できない場合はnull
     */
    function getDisplayDomain(linkElement){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const label = linkElement.querySelector("img, video") ? getCardLink(linkElement) : linkElement;
                return getDomainFromText(getCardSourceText(label));
            }
            default:
                return getDisplayDomainDefault(linkElement);
        }
    }

    /**
     * カードに表示されているドメイン文字列を取得します（旧バージョンでのみ使用）
     * @param {*} linkElement リンク要素
     * @returns {string|null} カードに表示されているドメイン文字列、取得できない場合はnull
     */
    function getDisplayDomainDefault(linkElement){
        let text = "";
        if(linkElement.ariaLabel){
            text = linkElement.ariaLabel.split(" ")[0].trim();
        } else if(linkElement.textContent){
            let spanLst = linkElement.getElementsByTagName("span");
            for(const span of spanLst) {
                const nodeText = getNodeText(span);
                if(isDomainText(nodeText)) {
                    text = nodeText;
                    break;
                }
            }
        }

        if(!text){
            return null;
        }

        const domainMatch = text.match(/\b((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,})\b/);
        if(domainMatch && domainMatch[1]){
            return domainMatch[1];
        }

        return text.split(/\s+/)[0];
    }

    function isDomainText(text) {
        if (!text || typeof text !== 'string') {
            return false;
        }
        
        text = text.trim();
        
        if (/\s/.test(text)) {
            return false;
        }
        
        const domainPattern = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
        
        if (!domainPattern.test(text)) {
            return false;
        }
        
        const parts = text.split('.');
        const tld = parts[parts.length - 1];
        if (tld.length < 2) {
            return false;
        }
        
        return true;
    }
    
    function getPostClass(){
        let l;
        let classList = [];
        let searchTag;

        if(X_OPTION.INSERT_DEFAULT_CLASS){
            classList = POST_CLASS.concat(X_OPTION.POST_CLASS);
        } else {
            classList = X_OPTION.POST_CLASS;
        }

        for(let i=0;i<classList.length;i++){
            if(classList[i][2] != void 0){
                searchTag = classList[i][2].trim();
            } else {
                searchTag = "div";
            }
            let t = document.getElementsByTagName(searchTag);
            let cnt = 0;
            for(let x=0;x<t.length;x++){
                if(t[x].dataset.testid == TWEET_DATA){
                    cnt++
                }
            }
            if(0 < cnt){ return classList[i]; }
        }

        for(let i=0;i<classList.length;i++){
            l = document.getElementsByClassName(classList[i][0]);
            if(0 < l.length){
                return classList[i];
            }
        }
    }
    
    function PostBlockCheck(post){
        block_type = -1;
        // ダイアログ内の投稿は背面のリプライ数にも含めない。
        if(isDialog(post)) return false;
        const userName = getPostUserName(post, true);
        // 自分の投稿を除外するオプションが有効で自分のポストの場合、ミュート処理をスキップ
        if(X_OPTION.EXCLUDE_MY_POSTS && X_OPTION.EXCLUDE_MY_POSTS.trim() !== ""){
            if(userName === X_OPTION.EXCLUDE_MY_POSTS.trim().replace("@", "")){
                return false;
            }
        }

        if(fromSearchStop) return false;

        if(safe_user_list.includes(userName)){
            return false;
        }

        /* ポストページに関するオプション処理 */
        if(isPostPageOptionActive()) {
            if(X_OPTION.POST_TREE_NONBLOCK && isPostTree(post)){
                return false;
            }
            /* ミュートワードオプション適用する場合（セーフ判定するためポストページ最優先） */
            if(X_OPTION.REPLY_MUTE_WORD_SETTINGS_APPLY) {
                switch(postWordCheck(post)){
                    case WORD_BLOCK_TYPE.BLOCKED:
                        block_type = 0;
                        return true;
                    case WORD_BLOCK_TYPE.EXCLUDE:
                        return false;
                }
            }

            /* 表示中ユーザーの投稿は除外 */
            if(getUrlUserName() != "" && getUrlUserName() == userName){
                return false;
            }

            /* 認証アカウントミュート判定 */
            if(X_OPTION.REPLY_VERIFIED_HDN) {
                if(isVerified(post)){
                    block_type = 5;
                    return true;
                }
            }
            /* 絵文字のみポストミュート判定 */
            if(X_OPTION.REPLY_EMOJI_ONLY_HDN) {
                if(isEmojiOnlyPost(getPostText(post))){
                    block_type = 12;
                    return true;
                }
            }
            /* テキスト無しポストミュート判定 */
            if(X_OPTION.REPLY_NO_TEXT_HDN && canEvaluatePostText(post)) {
                if(getPostText(post).trim() == ""){
                    block_type = 13;
                    return true;
                }
            }
            /* 日本語比率ミュート判定 */
            if(0 < X_OPTION.REPLY_JPN_RATIO_HDN && canEvaluatePostText(post)) {
                if(getJapaneseRatio(getPostTextTag(post)) < X_OPTION.REPLY_JPN_RATIO_HDN){
                    block_type = 14;
                    return true;
                }
            }
            /* 同ユーザー複数投稿判定 */
            if(1 < X_OPTION.REPLY_MULTI_COUNT_BORDER &&
                (replyCounts.get(userName) || 0) >= X_OPTION.REPLY_MULTI_COUNT_BORDER){
                block_type = 15;
                return true;
            }
        }

        /* アクティブURLでない場合、ミュート系処理は実行しない */
        if(!activeUrl) {
            return false;
        }

        /* ミュートワードチェック */
        switch(postWordCheck(post)){
            case WORD_BLOCK_TYPE.BLOCKED:
                block_type = 0;
                return true;
            case WORD_BLOCK_TYPE.EXCLUDE:
                return false;
        }

        /* アカウント名ミュート判定 */
        switch(AccountWordCheck(post)){
            case WORD_BLOCK_TYPE.BLOCKED:
                block_type = 21;
                return true;
        }

        /* ミュートユーザー判定 */
        if(0 < X_OPTION.MUTE_USER_NAME.length){
            const postUserName = userName.toUpperCase();
            if(X_OPTION.MUTE_USER_NAME.some(item => typeof item === "string" && postUserName == item.toUpperCase())){
                block_type = 22;
                return true;
            }
        }

        /* 表示中ユーザーの投稿は除外 */
        if(getUrlUserName() != "" && getUrlUserName() == userName){
            return false;
        }

        if(0 < manual_spam_list.length){
            if(manual_spam_list.includes(userName)){
                block_type = 7;
                return true;
            }
        }

        if(0 < X_OPTION.TAG_BORDER){
            if(X_OPTION.TAG_BORDER <= TagCount(post)){
                block_type = 1;
                return true;
            }
        }
        if(0 < X_OPTION.SPACE_BORDER){
            if(X_OPTION.SPACE_BORDER  <= SpaceCount(post)){
                block_type = 2;
                return true;
            }
        }
        if(0 < X_OPTION.TAG_START_BORDER){
            if(X_OPTION.TAG_START_BORDER <= HashtagStartLine(post)){
                block_type = 3;
                return true;
            }
        }
        if(X_OPTION.DEFAULT_ICON_BLOCK){
            if(DefaultIcon(post)){
                block_type = 4;
                return true;
            }
        }
        if(X_OPTION.VERIFIED_HDN){
            if(isVerified(post)){
                block_type = 5;
                return true;
            }
        }
        if(0 < X_OPTION.ACCOUNTNAME_SPACE_BORDER){
            if(X_OPTION.ACCOUNTNAME_SPACE_BORDER <= AccountSpaceCount(post)){
                block_type = 8;
                return true;
            }
        }
        if(X_OPTION.SEARCH_HIT_USERNAME_BLOCK && canEvaluatePostText(post)){
            if(isSearchPage()){
                if(0 < getSearchWordList().length){
                    if(!(getSearchWordList(true).some(item => getPostText(post).toUpperCase().includes(item.toUpperCase())))){
                        if((getSearchWordList(true).some(item => getPostUserName(post).toUpperCase().includes(item.toUpperCase())))){
                            block_type = 9;
                            return true;
                        }
                    }
                }
            }
        }
        if(X_OPTION.SEARCH_HIT_ACCOUNTNAME_BLOCK && canEvaluatePostText(post)){
            if(isSearchPage()){
                if(0 < getSearchWordList().length){
                    if(!(getSearchWordList(true).some(item => getPostText(post).toUpperCase().includes(item.toUpperCase())))){
                        if((getSearchWordList(true).some(item => getPostAccountName(post).toUpperCase().includes(item.toUpperCase())))){
                            block_type = 20;
                            return true;
                        }
                    }
                }
            }
        }
        if(X_OPTION.SEARCH_NO_HIT_BLOCK && canEvaluatePostText(post)) {
            if(isSearchPage()) {
                if (0 < getSearchWordList().length) {
                    if(!isSearchWordMatch(getPostText(post), X_OPTION.SEARCH_ALL_WORD_REQUIRED, X_OPTION.SEARCH_QUOTED_WORD_REQUIRED, true)) {
                        block_type = 18;
                        return true;
                    }
                }
            }
        }
        if(trend_data_enable && 0 < X_OPTION.TREND_WORD_BORDER_TEXT){
            if(X_OPTION.TREND_WORD_BORDER_TEXT <= getTrendWordCount(getPostText(post).toUpperCase())){
                block_type = 10;
                return true;
            }
        }

        if(trend_data_enable && 0 < X_OPTION.TREND_WORD_BORDER_NAME){
            if(X_OPTION.TREND_WORD_BORDER_NAME <= getTrendWordCount(getPostAccountName(post).toUpperCase())){
                block_type = 11;
                return true;
            }
        }

        if(X_OPTION.AUTO_TRANSLATION_POST_BLOCK) {
            if(isAutoTranslationPost(post, X_OPTION.AUTO_TRANSLATION_POST_BLOCK_QUOTED_POST)){
                block_type = 19;
                return true;
            }
        }
        return false;
    }
    
    function removeHiddenPost(id){
        if(hiddenPosts.delete(id)) hiddenListDirty = true;
    }

    function PostBlock(post, post_parent, id){
        // 検索切り替えで件数をリセットしたときは、非表示のまま再利用された投稿も登録する。
        if(!hiddenPosts.has(id)){
            hiddenPosts.set(id, {
                fullText: X_OPTION.POST_CHECK_ALL ? (post.innerText || getFullPostText(post)) : "",
                reason: block_type,
                user: getPostUserName(post, false),
                url: getPostUrl(post),
                name: getPostAccountName(post),
                text: getPostText(post)
            });
            hiddenListDirty = true;
        }
        if(post_parent.style.visibility != "hidden"){
            // カウントから除外した場合でも非表示は実行
            if(!filteredPostStyles.has(post_parent)) {
                const property = x_update_type_value === x_update_type.update_2026_12 ? "display" : "height";
                const style = post_parent.style;
                filteredPostStyles.set(post_parent, ["visibility", property].map(name =>
                    [name, style.getPropertyValue(name), style.getPropertyPriority(name)]
                ));
            }
            post_parent.style.visibility = "hidden";
            post_parent.dataset.xsfHiddenPostId = id;
            switch(x_update_type_value) {
                case x_update_type.update_2026_12:
                    // 投稿自体に上下の余白があるため、高さだけでは空白が残る
                    post_parent.style.display = "none";
                    break;
                default:
                    post_parent.style.height = "0px";
                    break;
            }
            post_parent.setAttribute(DATA_XFILTER_HIDDEN, "true");
        }
    }

    /**
     * ポストのミュートワード判定を行います
     * @param {*} post 対象のポスト
     * @returns WORD_BLOCK_TYPE.BLOCKED: ミュート対象, WORD_BLOCK_TYPE.EXCLUDE: セーフワード対象, WORD_BLOCK_TYPE.NONE: ミュート対象外
     */
    function postWordCheck(post) {
        let postl;
        if(X_OPTION.POST_CHECK_ALL){
            const container = getPostParent(post, postClass_Hierarchy[1]);
            postl = getFullPostText(container).split(/\n/);
        } else {
            postl = getPostText(post).split(/\n/);
            if(X_OPTION.POST_CHECK_QUOTED && isQuotedPost(post)){
                // 「引用ポストにも適用する」オプションONの時は引用ポスト本文を結合
                postl = postl.concat(getQuotePostText(post).split(/\n/));
            }
        }

        // セーフワードチェック
        for(let i=0;i<X_OPTION.EXCLUDE_WORDS.length;i++){
            if(typeof X_OPTION.EXCLUDE_WORDS[i] !== "string"){
                continue;
            }
            const searchString = getSearchString(X_OPTION.EXCLUDE_WORDS[i]);
            if(searchString.trim() == ""){
                continue;
            }
            if(X_OPTION.EXCLUDE_WORDS[i].trim() != ""){
                for(let p=0;p<postl.length;p++){
                    if(isRegexSearch(X_OPTION.EXCLUDE_WORDS[i]) || X_OPTION.REG_EXP){
                        try {
                            if(ConvertUppercase(HiraToKana(postl[p])).match(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.EXCLUDE; }
                            if(X_OPTION.POST_CHECK_ACCOUNTNAME) {
                                /* 「アカウント名にも適用する」オプションONの時はアカウント名もチェック */
                                if(ConvertUppercase(HiraToKana(getPostAccountName(post))).match(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.EXCLUDE; }
                            }
                        } catch(e) {
                            ;
                        }
                    } else {
                        if(ConvertUppercase(HiraToKana(postl[p])).includes(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.EXCLUDE; }
                        if(X_OPTION.POST_CHECK_ACCOUNTNAME) {
                            /* 「アカウント名にも適用する」オプションONの時はアカウント名もチェック */
                            if(ConvertUppercase(HiraToKana(getPostAccountName(post))).includes(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.EXCLUDE; }
                        }
                    }
                }
            }
        }

        for(let i=0;i<X_OPTION.BLOCK_WORDS.length;i++){
            if(typeof X_OPTION.BLOCK_WORDS[i] !== "string"){
                continue;
            }
            const searchString = getSearchString(X_OPTION.BLOCK_WORDS[i]);
            if(searchString.trim() == ""){
                continue;
            }
            if(X_OPTION.BLOCK_WORDS[i].trim() != ""){
                for(let p=0;p<postl.length;p++){
                    if(isRegexSearch(X_OPTION.BLOCK_WORDS[i]) || X_OPTION.REG_EXP){
                        try {
                            if(ConvertUppercase(HiraToKana(postl[p])).match(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
                            if(X_OPTION.POST_CHECK_ACCOUNTNAME) {
                                /* 「アカウント名にも適用する」オプションONの時はアカウント名もチェック */
                                if(ConvertUppercase(HiraToKana(getPostAccountName(post))).match(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
                            }
                        } catch(e) {
                            ;
                        }
                    } else {
                        if(ConvertUppercase(HiraToKana(postl[p])).includes(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
                        if(X_OPTION.POST_CHECK_ACCOUNTNAME) {
                            /* 「アカウント名にも適用する」オプションONの時はアカウント名もチェック */
                            if(ConvertUppercase(HiraToKana(getPostAccountName(post))).includes(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
                        }
                    }
                }
            }
        }
        return WORD_BLOCK_TYPE.NONE;
    }

    /**
     * アカウント名のミュート判定を行います
     * @param {*} post 対象のポスト
     * @returns WORD_BLOCK_TYPE.BLOCKED: ミュート対象, WORD_BLOCK_TYPE.NONE: ミュート対象外
     */
    function AccountWordCheck(post) {
        let accountName = getPostAccountName(post);
        for(let i=0;i<X_OPTION.MUTE_ACCOUNT_NAME.length;i++){
            if(typeof X_OPTION.MUTE_ACCOUNT_NAME[i] !== "string"){
                continue;
            }

            const searchString = getSearchString(X_OPTION.MUTE_ACCOUNT_NAME[i]);
            if(searchString.trim() == ""){
                continue;
            }
            if(isRegexSearch(X_OPTION.MUTE_ACCOUNT_NAME[i])){
                try {
                    if(ConvertUppercase(HiraToKana(accountName)).match(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
                } catch(e) {
                    ;
                }
            } else {
                if(ConvertUppercase(HiraToKana(accountName)).includes(ConvertUppercase(HiraToKana(searchString)))){ return WORD_BLOCK_TYPE.BLOCKED; }
            }
        }
        return WORD_BLOCK_TYPE.NONE;
    }

    /**
     * 正規表現での検索を行うかどうかを判定します
     * @param {*} str 検索ワード
     * @returns 検索ワードの先頭が「regex:」で始まる場合はtrue
     */
    function isRegexSearch(str) {
        if(str.startsWith("regex:")) {
            return true;
        }
        return false;
    }

    /**
     * 検索に使用する文字列を返却します
     * @param {*} str 検索ワード
     * @returns 検索ワードの先頭が「regex:」で始まる場合は「regex:」を除いた文字列、それ以外はそのままの文字列
     */
    function getSearchString(str) {
        if(str.startsWith("regex:")) {
            return str.substring(6);
        }
        return str;
    }

    const filteredPostStyles = new WeakMap();

    function restoreFilteredPost(container) {
        const original = filteredPostStyles.get(container);
        if(!original) return;
        for(const [name, value, priority] of original) {
            if(value) container.style.setProperty(name, value, priority);
            else container.style.removeProperty(name);
        }
        filteredPostStyles.delete(container);
        container.removeAttribute(DATA_XFILTER_HIDDEN);
        delete container.dataset.xsfHiddenPostId;
    }

    /**
     * ミュートされたポストを解除します
     */
    function PostBlockRelease() {
        document.querySelectorAll('[' + DATA_XFILTER_HIDDEN + '="true"]').forEach(restoreFilteredPost);
        postBlockCounterReset();
        BlockCount();
    }

    function AddLinkClickListener(post){
        if(!X_OPTION.LINK_CLICK_URL_CHECK){
            return;
        }
        
        let links = post.getElementsByTagName("a");
        for(let i=0;i<links.length;i++){
            let link = links[i];
            if(link.href && link.href.startsWith("http") && !link.hasAttribute("data-link-check-added")){
                link.setAttribute("data-link-check-added", "true");
                link.addEventListener("click", function(event){
                    LinkClickCheck(this, event);
                }, false);
            }
        }
    }
    
    function HiraToKana(str){
        if(X_OPTION.HIRA_KATA_COV){
            return str.replace( /[\u3042-\u3093]/g, m => String.fromCharCode(m.charCodeAt(0) + 96));
        } else {
            return str;
        }
    };

    function ConvertUppercase(str){
        if(X_OPTION.CASE_CONV){
            return str.toUpperCase();
        } else {
            return str;
        }
    }
    
    /**
     * ポストに含まれるハッシュタグの数を返します
     * @param {*} post ポストデータ
     * @returns タグの数
     */
    function TagCount(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                const tags = post.querySelectorAll(
                    'a[href^="/hashtag/"], a[href^="https://x.com/hashtag/"]'
                );
                return Array.from(tags).filter(tag =>
                    !tag.closest('[data-slot="embedded-tweet-frame"]')
                ).length;
            default:
                let cnt = 0;
                let a = post.getElementsByTagName("a");
                for(let i=0;i<a.length;i++){
                    if(a[i].href.includes("?src=hashtag_click")){
                        cnt++;
                    }
                }
                return cnt;
        }
    }

    function HashtagStartLine(post){
        let cnt = 0;
        let a = getPostText(post).split(/\n/);
        for(let i=0;i<a.length;i++){
            if(a[i].trim().startsWith("#")){
                cnt++;
            }
        }
        return cnt;
    }

    function SpaceCount(post){
        let cnt = 0;
        let a = getPostText(post).split(/\n/);
        let r;
        for(let i=0;i<a.length;i++){
            r = a[i].trim().match(/[ ][ぁ-んァ-ヶー一-龯]/g);
            if(r != null){
                cnt += r.length;
            }
        }
        cnt = cnt == null ? 0 : cnt;
        return cnt;
    }
    
    /**
     * デフォルトアイコンのアカウントかどうかを判定します
     * @param {*} post ポストデータ
     * @returns デフォルトアイコンアカウントのポストの場合true
     */
    function DefaultIcon(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const user = getPostUserName(post, true);
                const avatar = user && post.querySelector('a[href="/' + user + '" i] img');
                return !!avatar?.src && avatar.src.split(/[?#]/)[0].endsWith(X_OPTION.DEFAULT_ICON_NAME);
            }
            default:
                let a = getPostParent(post, postClass_Hierarchy[1]).getElementsByTagName("img");
                for(let i=0;i<a.length;i++){
                    if(a[i].src.endsWith(X_OPTION.DEFAULT_ICON_NAME)){
                        return true;
                    }
                }
                break;
        }
    }
    
    function FilterActiveCheck(){
        let url = getLUrl().replace("https://", "");
        for(let i=0;i<X_OPTION.TARGET_URL.length;i++){
            if(url.match(X_OPTION.TARGET_URL[i])){ return true; }
        }
        return false;
    }

    function getTrend(){
        let trend = new Array();
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                for(const item of document.querySelectorAll(TREND_SELECTOR_2026_12)){
                    try{
                        const word = (new URL(item.dataset.href, location.origin).searchParams.get("q") || "").trim().replace(/^"(.*)"$/, "$1").trim();
                        if(word != ""){
                            trend.push(word.replace("#", "").toUpperCase());
                        }
                    } catch(e){
                        ;
                    }
                }
                break;
            default:
                let doc = document.getElementsByTagName("div");
                for(let i=0;i<doc.length;i++){
                    if(doc[i].dataset.testid == "trend"){
                        try{
                            if(doc[i].children[0].children[1].innerText.trim() != ""){
                                trend.push(doc[i].children[0].children[1].innerText.replace("#", "").toUpperCase());
                            }
                        } catch(e){
                            ;
                        }
                    }
                }
                break;
        }
        return trend;
    }

    function isTrendPage(){
        return location.pathname === TREND_PATH;
    }

    /* リプライ系のオプションが有効かどうか */
    function isPostPageOptionActive() {
        return (X_OPTION.REPLY_VERIFIED_HDN || 
                X_OPTION.REPLY_EMOJI_ONLY_HDN || 
                X_OPTION.REPLY_NO_TEXT_HDN || 
                0 < X_OPTION.REPLY_JPN_RATIO_HDN ||
                1 < X_OPTION.REPLY_MULTI_COUNT_BORDER ||
                X_OPTION.REPLY_MUTE_WORD_SETTINGS_APPLY ||
                X_OPTION.POST_TREE_NONBLOCK
            ) && isPostPage(timelineUrl);
    }

    function isPostPage(url = location.href) {
        const postPagePattern = /^https:\/\/(x|twitter)\.com\/[^\/]+\/status\/\d+/;
        return postPagePattern.test(url);
    }

    /* 絵文字のみの文字列でtrue */
    function isEmojiOnlyPost(text) {
        if (!text || typeof text !== 'string') {
            return false;
        }
        const cleaned = text.replace(/[\s\n\r]/g, '');
        if (cleaned.length === 0) {
            return false;
        }
        const emojiRegex = /^[\p{Extended_Pictographic}\p{Emoji_Component}\p{Emoji_Presentation}\p{Emoji_Modifier_Base}\u200d\ufe0f]+$/u;
        return emojiRegex.test(cleaned);
    }

    /**
     * リンクカードが動画要素かどうかを確認します
     * @param {*} card リンクカード
     * @returns ビデオカードであればtrue
     */
    function isVideoCard(card) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                return card ? card.querySelector("video") != null : null;
            default:
                return isVideoCardDefault(card);
        }
    }

    /**
     * リンクカードが動画要素かどうかを確認します（旧バージョンのみ使用）
     * @param {*} card リンクカード
     * @returns ビデオカードであればtrue
     */
    function isVideoCardDefault(card) {
        try {
            if (card == null) { return null; }
            if (card.dataset == null) { return null; }
            if (card.dataset.xsfSeenAt == void 0) {
                card.dataset.xsfSeenAt = String(Date.now());
            }
            const remaining = 800 - (Date.now() - Number(card.dataset.xsfSeenAt));
            if (remaining > 0) {
                // DOM更新がなくても動画判定を完了する。複数のカードで再確認タイマーを共有する。
                if(legacyCardRetry === null){
                    legacyCardRetry = setTimeout(() => {
                        legacyCardRetry = null;
                        if(x_update_type_value === x_update_type.default && (X_OPTION.LINK_EMPHASIS_ALL || FilterActiveCheck())){
                            CardLinkEmphasis();
                        }
                    }, remaining);
                }
                return null;
            }
            const container = card.closest('article') || (card.parentElement && card.parentElement.parentElement) || card;
            if (!container) { return null; }
            if (container.querySelector('[data-testid="videoComponent"]')) {
                return true;
            }
            if (container.querySelector('video')) {
                return true;
            }
            return false;
        } catch(e) {
            return null;
        }
    }

    function hasValidTrendData(){
        const age = Date.now() - trend_save_datetime;
        return trend_word_list.length > 0 && trend_save_datetime > 0 && age >= 0 && age < TREND_VALID_MS;
    }

    function UpdateTrendState(){
        if(!isTrendPage()){
            trend_save_flag = false;
        } else if(!trend_save_flag || trend_word_list.length < 30 || !hasValidTrendData()){
            SaveTrend(getTrend());
        }

        const valid = hasValidTrendData();
        if(trend_data_enable && !valid){
            // 画面外の投稿も含め、期限切れのトレンドによる記録だけを取り消す。
            for(const [id, entry] of hiddenPosts){
                if(entry.reason === 10 || entry.reason === 11) removeHiddenPost(id);
            }
        }
        trend_data_enable = valid;
    }

    function SaveTrend(trend){
        if(trend.length == 0){ return; }
        // 同じ画面を開いたままの再判定で、変化のない一覧の有効期限を延長しない。
        if(trend_save_flag && trend.length === trend_word_list.length && trend.every((word, i) => word === trend_word_list[i])) return;
        trend_word_list = trend;
        trend_save_datetime = Date.now();
        chrome.storage.local.set({
            XFILTER_OPTION_TREND_SAVE: JSON.stringify(trend),
            XFILTER_OPTION_TREND_SAVE_DATETIME: trend_save_datetime
        });
        trend_save_flag = true;
    }
    
    function BlockCount(){
        if(!X_OPTION.BLOCK_COUNT_VIEW){
            if(document.getElementById("x9uVvQH") != null){
                HiddenPostList_Cls();
            }
            return;
        }
        if(document.getElementById("x9uVvQH") == null){
            let addtag = document.createElement("div");
            addtag.id = "x9uVvQH";
            addtag.style.position = "fixed";
            addtag.style.top = "2.5em";
            addtag.style.left = "0.5em";
            document.body.appendChild(addtag);
            
            let buttonDiv = document.createElement("div");
            buttonDiv.id = "x9uVvQH_ar";
            buttonDiv.style.border = "solid 1px #cdcdcd";
            buttonDiv.style.backgroundColor = "#1DA1F2";
            buttonDiv.style.color = "#FFF";
            buttonDiv.style.cursor = "pointer";
            buttonDiv.style.padding = "0.3em 1em";
            buttonDiv.style.fontSize = "small";
            buttonDiv.style.borderRadius = "10px";
            buttonDiv.style.userSelect = "none";
            
            let iconSpan = document.createElement("span");
            iconSpan.id = "YgE1WQLD";
            
            let numSpan = document.createElement("span");
            numSpan.id = "x9uVvQH_num";
            numSpan.style.textAlign = "center";
            numSpan.style.marginRight = "0.2em";
            numSpan.style.marginLeft = "0.1em";
            numSpan.style.userSelect = "none";
            
            buttonDiv.appendChild(iconSpan);
            buttonDiv.appendChild(numSpan);
            addtag.appendChild(buttonDiv);
            
            document.getElementById("x9uVvQH_ar").addEventListener("click", HiddenPostList, false);
            CountBtn_MoveAction();
        }
        if((0 < X_OPTION.TREND_WORD_BORDER_NAME || 0 < X_OPTION.TREND_WORD_BORDER_TEXT) && trend_data_enable){
            document.getElementById("YgE1WQLD").innerText = "💾";
        } else {
            document.getElementById("YgE1WQLD").innerText = "";
        }
        const list = document.getElementById("x9uVvQH_lst_base");
        const listOpen = list && list.style.display !== "none";
        document.getElementById("x9uVvQH_ar").style.display = listOpen ? "none" : "block";
        document.getElementById("x9uVvQH_num").innerText = postHiddenStop || fromSearchStop ? "⏸" : hiddenPosts.size;
        if(listOpen && hiddenListDirty) RenderHiddenPostList();
    }

    function CountBtn_MouseDown(e) {
        CountBtnMoveStartTime = new Date();
        this.classList.add("drag");
        if(e.type === "mousedown") {
            var event = e;
        } else {
            var event = e.changedTouches[0];
        }
        var rect = this.getBoundingClientRect();
        cnt_x = event.clientX - rect.left;
        cnt_y = event.clientY - rect.top;
        document.body.addEventListener("mousemove", CountBtn_MouseMove, false);
        document.body.addEventListener("touchmove", CountBtn_MouseMove, false);
    }

    function CountBtn_MouseMove(e) {
        var drag = document.getElementsByClassName("drag")[0];
        if(e.type === "mousemove") {
            var event = e;
        } else {
            var event = e.changedTouches[0];
        }

        var newLeft = event.clientX - cnt_x;
        var newTop = event.clientY - cnt_y;
        
        var rect = drag.getBoundingClientRect();
        var maxLeft = window.innerWidth - rect.width;
        var maxTop = window.innerHeight - rect.height;
        
        newLeft = Math.max(0, Math.min(newLeft, maxLeft));
        newTop = Math.max(0, Math.min(newTop, maxTop));
        
        drag.style.left = newLeft + "px";
        drag.style.top = newTop + "px";

        drag.addEventListener("mouseup", CountBtn_MoveEnd, false);
        document.body.addEventListener("mouseleave", CountBtn_MoveEnd, false);
        drag.addEventListener("touchend", CountBtn_MoveEnd, false);
        document.body.addEventListener("touchleave", CountBtn_MoveEnd, false);
    }

    function CountBtn_MoveEnd(e) {
        var drag = document.getElementsByClassName("drag")[0];
        try {
            document.body.removeEventListener("mousemove", CountBtn_MouseMove, false);
            drag.removeEventListener("mouseup", CountBtn_MoveEnd, false);
            document.body.removeEventListener("touchmove", CountBtn_MouseMove, false);
            drag.removeEventListener("touchend", CountBtn_MoveEnd, false);
            drag.classList.remove("drag");
        } catch(err){
            ;
        }
    }

    let CountBtnMoveStartTime;
    function CountBtn_MoveAction(e){
        var elements = document.getElementById("x9uVvQH");
        elements.addEventListener("mousedown", CountBtn_MouseDown, false);
        elements.addEventListener("touchstart", CountBtn_MouseDown, false);
    }

    function HiddenPostList(){
        CountBtn_MoveEnd();
        if(200 < new Date().getTime() - CountBtnMoveStartTime.getTime()){ return; }
        if(document.getElementById("x9uVvQH_lst_base") == null){
            let addtag = document.createElement("div");
            addtag.id = "x9uVvQH_lst_base";
            addtag.style.position = "fixed";
            addtag.style.width = "100%";
            addtag.style.height = "100%";
            addtag.style.top = "0";
            addtag.style.left = "0";
            addtag.style.backgroundColor = "rgba(0,0,0,0.4)";
            addtag.style.backdropFilter = "blur(2px)";
            addtag.style.zIndex = "9999";
            
            let lstArea = document.createElement("div");
            lstArea.id = "x9uVvQH_lst_area";
            lstArea.style.backgroundColor = "rgba(207, 207, 207, 0.9)";
            lstArea.style.position = "fixed";
            lstArea.style.height = "90%";
            lstArea.style.width = "95%";
            lstArea.style.top = "5%";
            lstArea.style.left = "50%";
            lstArea.style.transform = "translateX(-50%)";
            lstArea.style.borderRadius = "12px";
            lstArea.style.boxShadow = "0 8px 32px rgba(0,0,0,0.3)";
            lstArea.style.overflow = "hidden";

            
            let lstDiv = document.createElement("div");
            lstDiv.id = "x9uVvQH_lst";
            lstDiv.style.position = "absolute";
            lstDiv.style.top = "2.5rem";
            lstDiv.style.left = "0";
            lstDiv.style.height = "calc(100% - 5.5rem)";
            lstDiv.style.overflowY = "auto";
            lstDiv.style.width = "100%";
            lstDiv.style.padding = "1rem";
            lstDiv.style.boxSizing = "border-box";
            
            let toggleBtn = document.createElement("div");
            toggleBtn.id = "x9uVvQH_toggle";
            toggleBtn.textContent = postHiddenStop ? "一時停止中⏸" : "実行中▶";
            toggleBtn.style.position = "absolute";
            toggleBtn.style.top = "0";
            toggleBtn.style.left = "0";
            toggleBtn.style.height = "2.5rem";
            toggleBtn.style.lineHeight = "2.5rem";
            toggleBtn.style.padding = "0 1rem";
            toggleBtn.style.backgroundColor = postHiddenStop ? "#ff9800" : "#4CAF50";
            toggleBtn.style.color = "#fff";
            toggleBtn.style.fontWeight = "bold";
            toggleBtn.style.cursor = "pointer";
            toggleBtn.style.transition = "background-color 0.2s";
            toggleBtn.style.borderRadius = "8px 0 0 0";
            toggleBtn.style.zIndex = "10000";
            toggleBtn.onmouseover = function(){
                this.style.opacity = "0.8";
            };
            toggleBtn.onmouseout = function(){
                this.style.opacity = "1";
            };
            toggleBtn.addEventListener("click", function(e){
                e.stopPropagation();
                postHiddenStop = !postHiddenStop;
                toggleBtn.textContent = postHiddenStop ? "一時停止中⏸" : "実行中▶";
                toggleBtn.style.backgroundColor = postHiddenStop ? "#ff9800" : "#4CAF50";
                if(postHiddenStop){
                    PostBlockRelease();
                } else {
                    // タイムラインの次の変更を待たず、表示中のポストを再判定する。
                    MainLoopX();
                }
            }, false);
            lstArea.appendChild(toggleBtn);
            
            let optionsBtn = document.createElement("div");
            optionsBtn.id = "x9uVvQH_options";
            optionsBtn.textContent = "⚙設定";
            optionsBtn.style.position = "absolute";
            optionsBtn.style.top = "0";
            optionsBtn.style.right = "0";
            optionsBtn.style.height = "2.5rem";
            optionsBtn.style.lineHeight = "2.5rem";
            optionsBtn.style.padding = "0 1rem";
            optionsBtn.style.backgroundColor = "#2196F3";
            optionsBtn.style.color = "#fff";
            optionsBtn.style.fontWeight = "bold";
            optionsBtn.style.cursor = "pointer";
            optionsBtn.style.transition = "background-color 0.2s";
            optionsBtn.style.borderRadius = "0 8px 0 0";
            optionsBtn.style.zIndex = "10000";
            optionsBtn.onmouseover = function(){
                this.style.opacity = "0.8";
            };
            optionsBtn.onmouseout = function(){
                this.style.opacity = "1";
            };

            optionsBtn.addEventListener("click", function(e){
                e.stopPropagation();
                showOptionsOverlay();
            }, false);

            lstArea.appendChild(optionsBtn);
            
            let closeBtn = document.createElement("div");
            closeBtn.id = "x9uVvQH_cls";
            closeBtn.textContent = "閉じる";
            closeBtn.style.position = "absolute";
            closeBtn.style.bottom = "0";
            closeBtn.style.height = "3rem";
            closeBtn.style.lineHeight = "3rem";
            closeBtn.style.width = "100%";
            closeBtn.style.textAlign = "center";
            closeBtn.style.fontWeight = "bold";
            closeBtn.style.fontSize = "1.1rem";
            closeBtn.style.background = "#f47521";
            closeBtn.style.color = "#fff";
            closeBtn.style.borderTop = "none";
            closeBtn.style.cursor = "pointer";
            closeBtn.style.transition = "opacity 0.2s";
            closeBtn.style.boxShadow = "none";
            closeBtn.onmouseover = function(){ this.style.opacity = "0.9"; };
            closeBtn.onmouseout = function(){ this.style.opacity = "1"; };
            
            lstArea.appendChild(lstDiv);
            lstArea.appendChild(closeBtn);
            addtag.appendChild(lstArea);
            
            document.body.appendChild(addtag);
            document.getElementById("x9uVvQH_cls").addEventListener("click", HiddenPostList_Cls, false);
            document.getElementById("x9uVvQH_lst_base").addEventListener("click", HiddenPostList_Cls, false);
            document.getElementById("x9uVvQH_lst").addEventListener("click", function(e){e.stopPropagation();}, false);
        } else {
            document.getElementById("x9uVvQH_lst_base").style.display = "block";
        }
        
        RenderHiddenPostList();
    }

    function RenderHiddenPostList(){
        hiddenListDirty = false;
        let listFragment = document.createDocumentFragment();
        
        let titleDiv = document.createElement('div');
        titleDiv.textContent = '【ミュートしたポスト】';
        titleDiv.style.textAlign = 'center';
        titleDiv.style.fontSize = 'large';
        titleDiv.style.color = '#000';
        titleDiv.style.marginTop = '10px';
        listFragment.appendChild(titleDiv);
        
        let mainDiv = document.createElement('div');
        mainDiv.style.color = '#000';
        mainDiv.style.overscrollBehavior = 'contain';
        listFragment.appendChild(mainDiv);
        
        let hr2 = document.createElement('hr');
        mainDiv.appendChild(hr2);
        
        let postsContainer = document.createElement('div');
        postsContainer.style.margin = '0 0.2rem';
        postsContainer.style.overscrollBehavior = 'contain';
        
        for(const entry of Array.from(hiddenPosts.values()).reverse()){
            /* ミュートワード一致で非表示のポストをリストに表示しない設定の場合は一覧追加処理スキップ */
            if(X_OPTION.MUTE_WORD_LIST_HIDDEN && entry.reason == 0){
                continue;
            }
            let btn = document.createElement('button');
            btn.addEventListener("click", AddSafe, false);
            btn.setAttribute('data-huserid', entry.user);
            btn.textContent = 'Safe';
            btn.style.marginRight = '0.4em';
            btn.style.padding = '0em 0.4em';
            btn.style.border = 'none';
            btn.style.borderRadius = '4px';
            btn.style.cursor = 'pointer';
            btn.style.fontWeight = 'bold';
            btn.style.fontSize = '0.8em';

            if(!(safe_user_list != void 0 && safe_user_list.includes(entry.user.replace("@", "")))){
                btn.style.backgroundColor = '#4CAF50';
                btn.style.color = '#fff';
            } else {
                btn.style.backgroundColor = '#cccccc';
                btn.style.color = '#666';
                btn.disabled = true;
                btn.style.cursor = 'not-allowed';
            }
            postsContainer.appendChild(btn);

            if(entry.url != null){
                let bracket1 = document.createElement('span');
                bracket1.textContent = '[ ';
                postsContainer.appendChild(bracket1);

                let link = document.createElement('a');
                link.href = entry.url;
                link.target = '_blank';
                link.textContent = '表示';
                link.style.color = 'blue';
                link.style.textDecoration = 'underline';
                postsContainer.appendChild(link);

                let bracket2 = document.createElement('span');
                bracket2.textContent = ' ]';
                postsContainer.appendChild(bracket2);
            }

            let contentSpan = document.createElement('span');
            if(X_OPTION.POST_CHECK_ALL) {
                contentSpan.textContent = entry.fullText;
            } else {
                contentSpan.textContent = '【' + entry.name + ' (' + entry.user + ')' + '】' + entry.text;
            }
            postsContainer.appendChild(contentSpan);

            let reasonSpan = document.createElement('span');
            reasonSpan.textContent = '（ミュート理由：' + BLOCK_TYPE_TEXT[entry.reason] + '）';
            reasonSpan.style.fontWeight = 'bold';
            postsContainer.appendChild(reasonSpan);

            let hr = document.createElement('hr');
            postsContainer.appendChild(hr);
        }

        mainDiv.appendChild(postsContainer);
        document.getElementById("x9uVvQH_lst").innerHTML = '';
        document.getElementById("x9uVvQH_lst").appendChild(listFragment);
        document.getElementById("x9uVvQH_ar").style.display = "none";
        let lstElement = document.getElementById("x9uVvQH_lst");
        if(lstElement){
            if(lstElement.dataset.shadowListenerAdded !== "true"){
                lstElement.addEventListener("scroll", UpdateCloseButtonShadow, false);
                lstElement.dataset.shadowListenerAdded = "true";
            }
            UpdateCloseButtonShadow();
        }
    }

    function AddSafe(ev){
        let idName = ev.target.dataset.huserid;
        if(confirm("ID「" + idName + "」をセーフリストに追加しますか？（設定の「セーフユーザー」に追加されます）")){
            SafeListLoad(function(){
                const user = idName.replace("@", "");
                safe_user_list.push(user);
                SafeListSave(function(){
                    // 画面外に移った同じユーザーの投稿も一覧から削除する。
                    for(const [id, entry] of hiddenPosts){
                        if(entry.user.replace("@", "") === user) removeHiddenPost(id);
                    }
                    MainLoopX();
                    alert("セーフリストに追加しました。");
                });
            });
        }
    }

    /**
     * ツール動作画面からオプション画面をオーバーレイで表示します
     * @returns {void}
     */
    function showOptionsOverlay(){
        if(document.getElementById(OPTION_OVERLAY_ID) != null){
            document.getElementById(OPTION_OVERLAY_ID).style.display = "block";
            return;
        }
        let overlay = document.createElement("div");
        overlay.id = OPTION_OVERLAY_ID;
        overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;" +
            "background:rgba(0,0,0,0.5);z-index:2147483647;";

        let frameWrapper = document.createElement("div");
        frameWrapper.style.cssText = "position:absolute;top:5%;left:50%;transform:translateX(-50%);" +
            "width:min(98%, 1200px);height:90%;";

        let frame = document.createElement("iframe");
        frame.src = chrome.runtime.getURL("option.html");
        frame.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;border:none;" +
            "border-radius:12px;background:#fff;box-shadow:0 8px 32px rgba(0,0,0,0.3);";

        let closeBtn = document.createElement("div");
        closeBtn.textContent = "✕ 閉じる";
        closeBtn.style.cssText = "position:absolute;top:0;right:0;transform:translateY(-110%);" +
            "color:#fff;cursor:pointer;font-weight:bold;padding:4px 8px;white-space:nowrap;";
        closeBtn.addEventListener("click", () => { CloseOptionsOverlay(); });
        overlay.addEventListener("click", (ev) => { if(ev.target === overlay) CloseOptionsOverlay(); });

        frameWrapper.appendChild(frame);
        frameWrapper.appendChild(closeBtn);
        overlay.appendChild(frameWrapper);
        document.body.appendChild(overlay);
    }

    /**
     * オーバーレイ表示していたオプション画面を閉じます
     * @returns {void}
     */
    function CloseOptionsOverlay(){
        if(X_OPTION.OPTION_CHANGE_DIALOG_HIDDEN == false) {
            alert("変更したオプションはページを再読み込みしてから反映されます。\n※このダイアログは「ツールシステム設定」から非表示に出来ます");
        }
        let overlay = document.getElementById(OPTION_OVERLAY_ID);
        if(overlay) overlay.style.display = "none";
    }

    function HiddenPostList_Cls(e){
        if(document.getElementById("x9uVvQH_lst_base") != null){
            document.getElementById("x9uVvQH_lst_base").style.display = "none";
            document.getElementById("x9uVvQH_ar").style.display = "block";
        }
    }

    /* 非表示一覧がスクロール可能な場合ボタンに影を付ける */
    function UpdateCloseButtonShadow(){
        let listEl = document.getElementById("x9uVvQH_lst");
        let closeBtn = document.getElementById("x9uVvQH_cls");
        if(!listEl || !closeBtn){ return; }

        const isScrollable = listEl.scrollHeight > (listEl.clientHeight + 1);
        const atBottom = Math.ceil(listEl.scrollTop + listEl.clientHeight) >= (listEl.scrollHeight - 1);

        if(isScrollable && !atBottom){
            closeBtn.style.boxShadow = "0 -6px 14px rgba(0, 0, 0, 0.25)";
        } else {
            closeBtn.style.boxShadow = "none";
        }
    }
    
    function getPostParent(post, h){
        let r = post;
        for(let i=0;i<h;i++){
            r = r.parentElement;
        }
        return r;
    }

    // 非表示時のinnerTextは空になるか改行が失われる。表示中も非表示中も
    // 同じDOMから判定し、名前・本文などの別々の行を連結しない。
    function getFullPostText(container) {
        const parts = [];
        function walk(node) {
            if(node.nodeType === Node.TEXT_NODE) {
                parts.push(node.textContent);
                return;
            }
            if(node.nodeType !== Node.ELEMENT_NODE || node.hidden ||
               node.matches("svg, script, style, .xsf-card-slide-info, .XGarIO3t")) return;
            if(node.tagName === "BR") {
                parts.push("\n");
                return;
            }
            const block = node.matches("div, p, article, section, li");
            if(block) parts.push("\n");
            for(const child of node.childNodes) walk(child);
            if(block) parts.push("\n");
        }
        walk(container);
        return parts.join("").replace(/\n+/g, "\n").trim();
    }

    /* ポストの本文を絵文字含めて取得 */
    function getPostText(post) {
        const t = getPostTextTag(post);
        if(!t) return "";
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                let res = "";
                const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
                for(let node = walker.nextNode(); node; node = walker.nextNode()){
                    if(node.nodeType === Node.TEXT_NODE){
                        res += node.textContent;
                    } else if(node.tagName === "BR"){
                        res += "\n";
                    } else if(node.tagName === "IMG"){
                        res += node.alt || node.title || "";
                    }
                }
                return res;
            }
            default:
                if(t != null){
                    let res = "";
                    (function walk(node){
                        if(!node){ return; }
                        if(node.nodeType === Node.TEXT_NODE){
                            res += node.textContent;
                            return;
                        }
                        if(node.nodeType === Node.ELEMENT_NODE){
                            if(node.tagName === "BR"){
                                res += "\n";
                                return;
                            }
                            if(node.tagName === "IMG"){
                                res += node.alt || node.title || "";
                                return;
                            }
                        }
                        for(let i=0;i<node.childNodes.length;i++){
                            walk(node.childNodes[i]);
                        }
                    })(t);
                    return res;
                }
            break;
        }
    }

    /**
     * 自動生成されるIDの接頭辞には依存せず、投稿自身が参照する要素だけを取得する
     * @param {*} post 投稿要素（DOM）
     * @param {*} name ラベルの名前（id末尾の文字列）
     * @returns ラベル要素（存在しない場合はnull）
     */
    function getPostLabelElement(post, name){
        const labelIds = (post.getAttribute("aria-labelledby") || "").split(/\s+/);
        const id = labelIds.find(id => id.endsWith("-" + name));
        const labelled = id && post.querySelector("#" + CSS.escape(id));
        if(labelled) return labelled;
        if(name !== "author" && name !== "attachments") return null;
        const selector = name === "author" ? ".x-middot-group" : '[id$="-attachments"]';
        return Array.from(post.querySelectorAll(selector)).find(el =>
            el.closest(QUOTE_FRAME) === post.closest(QUOTE_FRAME)
        ) || null;
    }

    const QUOTE_FRAME = '[data-slot="embedded-tweet-frame"]';

    // 未描画の本文を空文字と判定しない。添付のみの投稿は従来の判定を行う。
    function canEvaluatePostText(post) {
        if(x_update_type_value !== x_update_type.update_2026_12) return true;
        const text = getPostTextTag(post);
        if(text) return !!text.textContent.trim() || !!text.querySelector("img[alt]");
        const media = getPostLabelElement(post, "attachments");
        return !!media?.querySelector("img, video, " + QUOTE_FRAME);
    }

    function getPostTextTag(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const text = getPostLabelElement(post, "text");

                if (text) {
                    return text;
                }

                // 翻訳された引用元はlangが付かない。表示名もdir="auto"なので本文の改行用クラスで区別する。
                const frame = post.closest(QUOTE_FRAME);
                const selector = frame ? 'div[dir="auto"]:is([lang], .whitespace-pre-wrap)' : 'div[dir="auto"][lang]';
                for (const candidate of post.querySelectorAll(selector)) {
                    // 本文を探している投稿と同じ引用枠に限定する。
                    if (candidate.closest(QUOTE_FRAME) !== frame) {
                        continue;
                    }
                    return candidate;
                }
                return null;
            }
            default:
                let r = post.getElementsByTagName("div");
                for(let i=0;i<r.length;i++){
                    if(r[i].dataset.testid == TWEET_TEXT){
                        return r[i];
                    }
                }
                return document.createElement("div");
            break;
        }
    }

    function getTrendWordCount(text){
        let cnt = 0;
        for(const item of trend_word_list){
            if(text.includes(item)){
                cnt++;
            }
        }
        return cnt;
    }
    
    function getLUrl(){
        let url = timelineUrl || location.href;
        if(X_OPTION.URL_XT_CONVERT){
            url = url.replace('x.com', 'twitter.com');
        }
        return url;
    }

    // 引用や添付メディアのリンクではなく、投稿自身のURLから取得する
    function getPostStatusParts(post) {
        return post.dataset.href?.match(/^(?:https:\/\/(?:x|twitter)\.com)?\/(?<user>[A-Za-z0-9_]{1,15})\/status\/(?<id>\d+)(?:[/?#]|$)/)?.groups;
    }

    /**
     * ポストIDを取得します（status/の後ろの数値）
     * @param {*} post ポストデータ
     * @returns ポストID、取得出来ない場合null
     */
    function getPostId(post) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                return getPostStatusParts(post)?.id || null;
            default:
                try {
                    // ポスト内のすべてのリンクを取得
                    const links = post.querySelectorAll('a[href*="/status/"]');

                    for (let link of links) {
                        const href = link.getAttribute('href');
                        if (href) {
                            // status/の後ろの数値を抽出
                            const match = href.match(/\/status\/(\d+)/);
                            if (match && match[1]) {
                                return match[1];
                            }
                        }
                    }
                } catch (e) {
                    console.warn('Error in getPostId:', e);
                }
                return null;
        }
    }

    // 先に全件を集計し、しきい値に達した時点で最初の返信からミュートする。
    // 同じタイムラインでは画面外に移った返信も保持し、再描画時の二重集計を防ぐ。
    function collectReplyCounts(postList) {
        const ownUser = X_OPTION.EXCLUDE_MY_POSTS?.trim().replace("@", "");
        for(const post of postList){
            if(isDialog(post) || !getPostParent(post, postClass_Hierarchy[1])) continue;
            const id = getPostId(post);
            if(!id || countedReplyIds.has(id)) continue;

            // 投稿IDやユーザー名が後から描画された場合は次の更新で集計する。
            const user = getPostUserName(post, true);
            if(!user || user === ownUser) continue;
            countedReplyIds.add(id);
            replyCounts.set(user, (replyCounts.get(user) || 0) + 1);
        }
    }

    /**
     * ポストが認証済みアカウントから投稿された物かを確認
     * @param {*} post ポストデータ
     * @returns 認証済みアカウントの場合true
     */
    function isVerified(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const author = getPostLabelElement(post, "author");
                return !!author?.querySelector('svg use[href*="#icon-verified-premium"]');
            }
            default:
                let a = getPostParent(post, postClass_Hierarchy[1]).getElementsByTagName("svg");
                let t;
                for(let i=0;i<a.length;i++){
                    if(a[i].dataset.testid == "icon-verified"){
                        t = a[i];
                        while(t != null && t != void 0 && t.role != "article"){
                            if(t.role == "link" &&  t.tagName.toLowerCase() == "div"){
                                return false;
                            }
                            t = t.parentElement;
                        }
                        if(getComputedStyle(a[i]).color != "rgb(29, 155, 240)"){
                            return false;
                        }
                        return true;
                    }
                }
                return false;
        }
    }

    function isDialog(post){
        let a = post.parentElement;
        while(a != null && a != void 0){
            if(a.role == "dialog"){
                return true;
            }
            a = a.parentElement;
        }
        return false;
    }

    function getUrlUserName(){
        let url = getLUrl().split("/");
        let res = "";
        for(let i=0;i<url.length;i++){
            if(url[i] == "status"){
                res = url[i-1];
                break;
            }
        }
        return res;
    }

    /* ポストからユーザー名を取得 */
    /* dltAtがtrueのときはユーザー名から@を削除して返却 */
    function getPostUserName(post, dltAt){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const user = getPostStatusParts(post)?.user || "";
                return user && !dltAt ? "@" + user : user;
            }
            default:
                let a = getPostParent(post, postClass_Hierarchy[1]).getElementsByTagName("a");
                for(let i=0;i<a.length;i++){
                    // 旧UIではvisibility:hiddenの子要素からもユーザー名を取得する。
                    const name = a[i].textContent.trim();
                    if(name && a[i].href.split("/").pop() === name.replace("@", "")){
                        return dltAt ? name.replace("@", "") : name;
                    }
                }
                return "";
        }
    }

    /**
     * ポスト本体のURLを取得します
     * @param {*} post ポストデータ
     * @returns ポストURL、取得出来ない場合null
     */
    function getPostUrl(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const status = getPostStatusParts(post);
                return status ? "https://x.com/" + status.user + "/status/" + status.id : null;
            }
            default:
                let a = post.getElementsByTagName("a");
                for(let i=0;i<a.length;i++){
                    if(0 < a[i].getElementsByTagName("time").length){
                        return a[i].href;
                    }
                }

                try{
                    const links = post.querySelectorAll('a[href*="/status/"]');
                    for(const link of links){
                        const href = link.getAttribute('href');
                        if(!href){ continue; }
                        const m = href.match(/\/status\/(\d+)/);
                        if(m && m[1]){
                            let cleanHref = href.split('?')[0].replace(/\/analytics(?:\/.*)?$/, "");
                            if(cleanHref.startsWith('/')){
                                return 'https://x.com' + cleanHref;
                            }
                            return cleanHref;
                        }
                    }
                } catch(e){
                    ;
                }

                const id = getPostId(post);
                const user = getPostUserName(post, true);
                if(id && user){
                    return 'https://x.com/' + user + '/status/' + id;
                }
                return null;
        }
    }

    function AccountSpaceCount(post){
        let name = getPostAccountName(post);
        return (name.trim().match(/[ \u3000][ぁ-んァ-ヶー一-龯]/g) || []).length;
    }

    /**
     * ポストのアカウントネーム（表示名）を取得します（@から始まらない方）
     * @param {*} post ポストデータ
     * @returns ポストのアカウントネーム、取得出来ない場合空文字
     */
    function getPostAccountName(post){
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                const author = getPostLabelElement(post, "author");
                return author?.querySelector('a[href] [dir="auto"]')?.textContent.trim() || "";
            }
            default:
                let a = post.getElementsByTagName("a");
                let postId = getPostUserName(post, true);
                for(let i=0;i<a.length;i++){
                    if(a[i].role == "link" && a[i].href.endsWith(postId)){
                        const name = a[i].textContent.trim();
                        if(name) return name;
                    }
                }
                return "";
        }
    }

    // 検索欄の編集でミュートが解除されないよう、新旧UIとも検索結果のURLから検索語を取得する。
    function getSearchWord() {
        return new URL(timelineUrl || location.href).searchParams.get("q")?.trim() || "";
    }

    /*
     * 引数として渡された文字列に検索ワードが存在するかチェックします
     * - text: チェック対象の文字列
     * - isAllMatch: trueの場合、検索ワードのすべてがtextに含まれている場合のみtrueを返します。falseの場合、いずれかの検索ワードが含まれていればtrueを返します
     * - isQuotedRequired: trueの場合、引用符で囲まれた検索ワードが全て含まれていない限りtrueになりません
     * - searchConvert: trueの場合、検索ワードを検索用に変換（searchWordConversion）してからチェックします
     * - Return: 上記オプションを加味し検索ワードが存在する場合はtrue、存在しない場合はfalse
     */
    function isSearchWordMatch(text, isAllMatch = false, isQuotedRequired = false, searchConvert = false) {
        let searchWordList = getSearchWordList();
        if (searchWordList.length === 0) {
            return false;
        }
        // 検索ワードの変換が必要な場合、対象テキスト・検索ワード共に変換
        let searchText = searchConvert ? searchWordConversion(text) : text;
        if (searchConvert) {
            for(let item of searchWordList) {
                item[0] = searchWordConversion(item[0]);
            }
        }
        // どこかでマッチしたときのフラグ
        let anyMatch = false;
        for(let [word, isQuoted] of searchWordList) {
            if(searchText.includes(word)) {
                anyMatch = true;
                if(!isAllMatch && !isQuotedRequired) {
                    // 特にオプションが無い場合どこかでヒットしていればtrue
                    return true;
                }
            } else {
                if(isAllMatch) {
                    // 全必須オプションが設定されている状態で未ヒットが出た場合false
                    return false;
                }
                if(isQuotedRequired && isQuoted) {
                    // 引用付必須オプションがオンの状態で引用付ワード未ヒットの場合false
                    return false;
                }
            }
        }
        if(isAllMatch) {
            // 全必須オプション付きで即リターンしていない場合true
            return true;
        } else if(isQuotedRequired) {
            // 引用付必須オプション付きで即リターンしていない場合、anyMatch(=どこかにヒット)していればtrue
            return anyMatch;
        } else {
            // オプションなしでここに到達している場合どこのワードにもヒットしていないためfalse
            return false;
        }
    }


    /*
     * 検索ワードを分割して配列で返します。引用符(" または ')で囲まれていたワードは引用符を除去した上でisQuotedにtrueを設定します
     * 但し、コロン(:)を含むワードは除外します（lang:ja などの検索オプションを除外するため）
     * - simpleListがtrueの場合、単純に分割したワードの配列を返します（従来の形式）
     * - Return: [ [word, isQuoted], ... ]
    */
    function getSearchWordList(simpleList = false) {
        let res = [];
        let wordLst = getSearchWord().replaceAll("　", " ").match(/"[^"]*"|'[^']*'|[^\s]+/g) || [];
        if(0 < wordLst.length){
            for(let item of wordLst){
                let trimmedItem = item.trim();
                let isQuoted = /^(".*"|'.*')$/.test(trimmedItem);
                let word = trimmedItem.replace(/^("|')(.*)\1$/, "$2");
                if(word != "" && /.+:.+/.test(word) == false){
                    if(simpleList){
                        res.push(word);
                    } else {
                        res.push([word, isQuoted]);
                    }
                }
            }
        }
        return res;
    }

    /*
     * 投稿の表示行を取得します
     * - Return: 投稿の表示行の要素
     */
    function getPostViewLine() {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                return document.querySelector('main');
            default:
                return document.querySelector('[data-testid="primaryColumn"]');
        }
    }

    /*
     * 検索がfrom検索（ユーザー指定の検索）かどうかを判定します
     * - Return: from検索の場合true、それ以外はfalse
     */
    function isFromSearch() {
        let input = getSearchWord();
        return /^from:|[\s\u3000]+from:/i.test(input);
    }

    function isSearchPage(){
        let url = getLUrl().replace("https://", "");
        if(url.match("twitter.com/search")){ return true; }
        return false;
    }

    function isPostTree(post) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12: {
                // 会話ツリーの場合、アイコンの列に前後のポストとつなぐ線の要素が追加される
                const avatar = post.querySelector('[data-post-avatar]');
                if (!avatar || avatar.closest('[data-slot="embedded-tweet-frame"]')) return false;
                return avatar.parentElement.children.length > 1;
            }
            default:
                const tweet = post.closest('[data-testid="tweet"]');
                if (!tweet) return false;
                const avatar = tweet.querySelector('[data-testid="Tweet-User-Avatar"]');
                if (!avatar) return false;
                const avatarColumn = avatar.parentElement;
                return avatarColumn.children.length > 1;
        }
    }

    function isAutoTranslationPost(post, checkQuotedPost = false) {
        try {
            if (!post) {
                return false;
            }

            if (isSelfAutoTranslationPost(post)) {
                return true;
            }

            if (checkQuotedPost) {
                const quotedPost = getQuotePostElement(post);
                if (quotedPost) {
                    return isQuotedAutoTranslationPost(quotedPost);
                }
            }

            return false;
        } catch (e) {
            return false;
        }
    }

    /* ポスト本体（引用元を除く）が自動翻訳されているか判定 */
    function isSelfAutoTranslationPost(post) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                try {
                    return !!post && getAutoTranslationIcon2026_12(post, false) != null;
                } catch (e) {
                    return false;
                }
            default:
                let isTranslated = false;
                try {
                    if (!post) {
                        return isTranslated;
                    }

                    const tweetText = post.querySelector('[data-testid="tweetText"]');
                    if (!tweetText) {
                        return isTranslated;
                    }

                    const translationBlock = tweetText.previousElementSibling;
                    if (!translationBlock) {
                        return isTranslated;
                    }

                    const buttons = translationBlock.getElementsByTagName('button');

                    if (buttons.length === 0) {
                        return isTranslated;
                    }

                    const svg = getTranslationIconSvg(translationBlock);
                    if (!svg) {
                        return isTranslated;
                    }

                    for (const button of buttons) {
                        if ((svg.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
                            continue;
                        }

                        const textElements = translationBlock.querySelectorAll('span, div');
                        let hasTextBetween = false;

                        for (const textElement of textElements) {
                            if (textElement.contains(svg) || textElement.contains(button)) {
                                continue;
                            }
                            if ((svg.compareDocumentPosition(textElement) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
                                continue;
                            }
                            if ((textElement.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
                                continue;
                            }
                            if (textElement.textContent && textElement.textContent.trim() !== '') {
                                hasTextBetween = true;
                                break;
                            }
                        }

                        if (hasTextBetween) {
                            isTranslated = true;
                            break;
                        }
                    }

                    return isTranslated;
                } catch (e) {
                    return false;
                }
        }
    }

    function isQuotedAutoTranslationPost(quotedPost) {
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                try {
                    return !!quotedPost && getAutoTranslationIcon2026_12(quotedPost, true) != null;
                } catch (e) {
                    return false;
                }
            default:
                try {
                    if (!quotedPost) {
                        return false;
                    }

                    const tweetText = quotedPost.querySelector('[data-testid="tweetText"]');
                    if (!tweetText) {
                        return false;
                    }

                    const translationBlock = tweetText.previousElementSibling;
                    if (!translationBlock) {
                        return false;
                    }

                    if (translationBlock.querySelector('[data-testid]')) {
                        return false;
                    }

                    if (translationBlock.querySelector('a, button, [role="button"], [role="link"]')) {
                        return false;
                    }

                    const svg = getTranslationIconSvg(translationBlock);
                    if (!svg) {
                        return false;
                    }

                    const textElements = translationBlock.querySelectorAll('span, div');
                    for (const textElement of textElements) {
                        if (textElement.contains(svg)) {
                            continue;
                        }
                        if ((svg.compareDocumentPosition(textElement) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
                            continue;
                        }
                        if (textElement.textContent && textElement.textContent.trim() !== '') {
                            return true;
                        }
                    }

                    return false;
                } catch (e) {
                    return false;
                }
        }
    }

    /**
     * 自動翻訳の表示に使われているGrokアイコンを取得します（新レイアウトのみで使用）
     * 「このポストを説明する」ボタン等、ボタン・リンク内のGrokアイコンは対象外
     * @param {*} root 検索対象の要素（ポストまたは引用ポスト）
     * @param {*} includeQuoted trueの場合、root内の引用ポストのアイコンも対象とする
     * @returns 自動翻訳アイコンの要素、存在しない場合null
     */
    function getAutoTranslationIcon2026_12(root, includeQuoted) {
        for (const icon of root.querySelectorAll('svg[data-icon="icon-logo-grok"]')) {
            const control = icon.closest('button, a, [role="button"], [role="group"]');
            if (control && root.contains(control)) {
                continue;
            }
            const quotedFrame = icon.closest('[data-slot="embedded-tweet-frame"]');
            if (!includeQuoted && quotedFrame && root.contains(quotedFrame)) {
                continue;
            }
            return icon;
        }
        return null;
    }

    function getTranslationIconSvg(block) {
        const svgs = block.getElementsByTagName('svg');
        for (const svg of svgs) {
            const paths = svg.getElementsByTagName('path');
            for (const path of paths) {
                const d = path.getAttribute('d');
                if (d && d.startsWith('M12.745 20.54')) {
                    return svg;
                }
            }
        }
        return null;
    }

    function getQuotePostElement(postElement) {
        if (!postElement) return null;
        switch(x_update_type_value) {
            case x_update_type.update_2026_12:
                return postElement.querySelector(QUOTE_FRAME) ||
                    getPostLabelElement(postElement, "attachments")?.querySelector('[role="link"][data-href*="/status/"]:has(article)') || null;
            default:
                const linkElements = postElement.querySelectorAll('[role="link"]');
                for (const linkEl of linkElements) {
                    const hasUserName = linkEl.querySelector('[data-testid="User-Name"]');

                    if (hasUserName) {
                        return linkEl.parentElement;
                    }
                }
                return null;
        }
    }

    /*
     * ポストメニューに拡張機能のユーザーミュート項目を追加するクリックイベントを登録します
     * - Return: なし
     */
    function AddExtensionMuteMenu() {
        if(document.documentElement.dataset.xsfExtensionMuteListenerAdded === "true"){
            return;
        }

        document.documentElement.dataset.xsfExtensionMuteListenerAdded = "true";
        document.addEventListener("click", function(event){
            if(!activeUrl || !X_OPTION.ADD_MUTE_MENU){
                return;
            }
            const target = event.target;
            let sourcePost;
            let trigger;
            switch(x_update_type_value) {
                case x_update_type.update_2026_12: {
                    if(!(target instanceof Element)){ return; }
                    trigger = target.closest('button[aria-haspopup="menu"]');
                    sourcePost = trigger?.closest(POST_SELECTOR_2026_12);
                    const control = trigger?.closest('[data-engagement-action], [role="group"], [role="link"]');
                    if(!sourcePost || (control && control !== sourcePost)){
                        return;
                    }
                    break;
                }
                default:
                    if(!(target instanceof Element) || !target.closest('[data-testid="caret"]')){
                        return;
                    }
                    sourcePost = target.closest('article[data-testid="tweet"]');
                    break;
            }

            const addMenuItem = function(){
                let dropdown;
                switch(x_update_type_value) {
                    case x_update_type.update_2026_12: {
                        // 他のメニューに追加しないよう、開いたボタンと関連付けられたものに限定する
                        const menuId = trigger.getAttribute("aria-controls");
                        dropdown = menuId ? document.getElementById(menuId) :
                            trigger.id && document.querySelector('[role="menu"][aria-labelledby~="' + CSS.escape(trigger.id) + '"]');
                        break;
                    }
                    default:
                        const dropdowns = document.querySelectorAll('[data-testid="Dropdown"]');
                        dropdown = dropdowns[dropdowns.length - 1];
                        break;
                }
                if(!dropdown){
                    return false;
                }

                let userName;
                switch(x_update_type_value) {
                    case x_update_type.update_2026_12:
                        userName = getPostUserName(sourcePost, true);
                        break;
                    default:
                        userName = getExtensionMuteMenuUserName(dropdown, sourcePost);
                        break;
                }
                if(!userName){
                    return false;
                }

                const addedMenuItem = dropdown.querySelector('[data-xsf-extension-mute-menu="true"]');
                if(addedMenuItem){
                    if(addedMenuItem.dataset.xsfMuteUser == userName.toUpperCase()){
                        return true;
                    }
                    addedMenuItem.remove();
                }

                const menuItems = dropdown.querySelectorAll('[role="menuitem"]');
                if(menuItems.length === 0){
                    return false;
                }

                const extensionMenuItem = menuItems[menuItems.length - 1].cloneNode(true);
                switch(x_update_type_value) {
                    case x_update_type.update_2026_12:
                        // 複製元のIDやハイライト状態を引き継がないようにする
                        for(const element of [extensionMenuItem, ...extensionMenuItem.querySelectorAll("[id]")]){
                            element.removeAttribute("id");
                        }
                        extensionMenuItem.removeAttribute("data-highlighted");
                        break;
                }
                extensionMenuItem.dataset.xsfExtensionMuteMenu = "true";
                extensionMenuItem.dataset.xsfMuteUser = userName.toUpperCase();
                const menuLabel = "@" + userName + "さんをミュート（拡張機能）";
                const textWalker = document.createTreeWalker(extensionMenuItem, NodeFilter.SHOW_TEXT);
                const textNodes = [];
                const currentIcon = extensionMenuItem.querySelector("svg");
                if(currentIcon){
                    const muteIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                    muteIcon.setAttribute("viewBox", "0 0 24 24");
                    muteIcon.setAttribute("aria-hidden", "true");
                    muteIcon.setAttribute("width", "20");
                    muteIcon.setAttribute("height", "20");
                    muteIcon.setAttribute("fill", "currentColor");

                    const iconPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
                    // アイコンは非表示
                    iconPath.setAttribute("d", "");
                    muteIcon.appendChild(iconPath);

                    currentIcon.replaceWith(muteIcon);
                }
                let currentTextNode;
                while((currentTextNode = textWalker.nextNode())){
                    if(currentTextNode.nodeValue && typeof currentTextNode.nodeValue === "string" && currentTextNode.nodeValue.trim() !== ""){
                        textNodes.push(currentTextNode);
                    }
                }
                if(textNodes.length === 0){
                    return false;
                }
                textNodes[0].nodeValue = menuLabel;
                for(let i=1;i<textNodes.length;i++){
                    textNodes[i].nodeValue = "";
                }

                extensionMenuItem.addEventListener("click", function(event){
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();

                    const result = window.confirm("【X検索ミュートツール】\n@" + userName + "さんをミュートしますか？");

                    if(result) {
                        if(!X_OPTION.MUTE_USER_NAME.some(item => typeof item === "string" && item.toUpperCase() == userName.toUpperCase())){
                            X_OPTION.MUTE_USER_NAME.push(userName);
                            MuteUserNameSave(userName, function(){
                                MainLoopX();
                                alert("@" + userName + "さんをミュートしました。\n※このミュートはX検索ミュートツールでのみ有効です（公式のミュート機能に変更はありません）");
                            });
                        } else {
                            alert("@" + userName + "さんは既にミュート済みです。\n※ツールが動作していない画面、from検索や該当ユーザーのプロフィールを開くなど明示的にそのアカウントの情報を表示している場合はミュート済みでも表示されます");
                        }
                    }
                }, true);

                menuItems[menuItems.length - 1].after(extensionMenuItem);
                return true;
            };

            let observerTimeout;
            const observer = new MutationObserver(function(){
                if(addMenuItem()){
                    observer.disconnect();
                    clearTimeout(observerTimeout);
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
            setTimeout(function(){
                if(addMenuItem()){
                    observer.disconnect();
                    clearTimeout(observerTimeout);
                }
            }, 0);
            observerTimeout = setTimeout(function(){ observer.disconnect(); }, 2000);
        }, true);
    }

    /*
     * 保存済みオプションにミュートユーザー名を追加して保存します
     * X_OPTIONはページ読み込み時点の内容のため、他画面での変更を巻き戻さないよう保存済みの内容を読み直して更新します
     * - userName: 追加する「@」を除いたユーザー名
     * - cb: 保存完了後に実行するコールバック
     * - Return: なし
     */
    function MuteUserNameSave(userName, cb) {
        chrome.storage.local.get(["XFILTER_OPTION"]).then((result) => {
            let r;
            try{
                r = JSON.parse(result.XFILTER_OPTION);
            } catch(e){
                r = {};
            }
            if(r == void 0 || r == null){ r = {}; }

            let muteUserNameList = getOptionPram(r.MUTE_USER_NAME, [], TYPE_ARRAY);
            if(!muteUserNameList.some(item => typeof item === "string" && item.replace("@", "").toUpperCase() == userName.toUpperCase())){
                muteUserNameList.push(userName);
            }
            r.MUTE_USER_NAME = muteUserNameList;

            chrome.storage.local.set({"XFILTER_OPTION": JSON.stringify(r)}).then(() => {
                if(cb){ cb(); }
            });
        });
    }

    /*
     * ポストメニュー内のURLから対象ユーザー名を取得します
     * URLから取得できない場合は、クリック元ポストのURLまたは表示内容から取得します
     * - dropdown: 対象のポストメニュー要素
     * - sourcePost: メニューを開いたクリック元のポスト要素
     * - Return: @を除いたユーザー名。取得できない場合は空文字
     */
    function getExtensionMuteMenuUserName(dropdown, sourcePost) {
        const links = dropdown.querySelectorAll('a[href]');
        let statusUserName = "";
        for(const link of links){
            const linkUser = getUserNameFromXUrl(link.href);
            if(!linkUser){
                continue;
            }
            const pathParts = new URL(link.href, location.origin).pathname.split("/").filter(Boolean);
            if(pathParts.length === 1){
                return linkUser;
            }
            if(pathParts[1] === "status"){
                statusUserName = linkUser;
            }
        }
        if(statusUserName){
            return statusUserName;
        }

        if(sourcePost){
            return getUserNameFromXUrl(getPostUrl(sourcePost)) || getPostUserName(sourcePost, true);
        }
        return "";
    }

    /*
     * XまたはTwitterのURLからユーザー名を取得します
     * - url: ユーザー名を取得するURL
     * - Return: URLの先頭パスにあるユーザー名。取得できない場合は空文字
     */
    function getUserNameFromXUrl(url) {
        if(!url){
            return "";
        }
        try {
            const parsedUrl = new URL(url, location.origin);
            if(parsedUrl.hostname !== "x.com" && parsedUrl.hostname !== "twitter.com" &&
                parsedUrl.hostname !== "www.x.com" && parsedUrl.hostname !== "www.twitter.com"){
                return "";
            }

            const pathParts = parsedUrl.pathname.split("/").filter(Boolean);
            const userName = pathParts[0] || "";
            const reservedPaths = ["compose", "explore", "hashtag", "home", "i", "intent", "messages", "notifications", "privacy", "search", "settings", "tos"];
            if(reservedPaths.includes(userName.toLowerCase()) || !/^[A-Za-z0-9_]{1,15}$/.test(userName)){
                return "";
            }
            return userName;
        } catch(e) {
            return "";
        }
    }
    
    /**
     * 引用ポストの本文を取得します
     * @param {Element} ポスト要素（引用元を含むポスト要素）
     * @returns {string} 引用ポストの本文文字列。引用ポストがない、または本文が取得できない場合は空文字列
     */
    function getQuotePostText(post) {
        const quotedPost = getQuotePostElement(post);
        return quotedPost ? getPostText(quotedPost) : "";
    }

    /**
     * 引用ポストの有無を判定します
     * @param {Element} post 
     * @returns {boolean} 引用ポスト付きポストの場合はtrue、そうでない場合はfalseを返します
     */
    function isQuotedPost(post) {
        return getQuotePostElement(post) !== null;
    }

    /**
     * ポストをクリックした際に新しいウィンドウで開くように設定します
     * @param {*} post ポストデータ
     */
    function postTapNewWindow(post) {
        if(!post || post.dataset.xsfPostTapNewWindowAdded === "true"){
            return;
        }

        post.dataset.xsfPostTapNewWindowAdded = "true";
        post.addEventListener("click", function(event){
            if(event.defaultPrevented){
                return;
            }

            if(event.button !== 0){
                return;
            }

            if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey){
                return;
            }

            const selection = window.getSelection ? window.getSelection() : null;
            if(selection && String(selection).trim() !== ""){
                return;
            }

            const target = event.target;
            if(!(target instanceof Element)){
                return;
            }

            const interactive = target.closest('a, button, input, textarea, select, label, summary, [role="button"], [role="link"], [role="menuitem"], [contenteditable="true"]');
            if(interactive && interactive !== post){
                return;
            }

            switch(x_update_type_value) {
                case x_update_type.update_2026_12:
                    if(target.closest('video, [data-press-control], [data-engagement-action]')){
                        return;
                    }
                    break;
                default:
                    if(target.closest('[data-testid="caret"], [data-testid="reply"], [data-testid="retweet"], [data-testid="like"], [data-testid="bookmark"], [data-testid="videoComponent"], [data-testid="placementTracking"]')){
                        return;
                    }
                    break;
            }

            const postUrl = getPostUrl(post);
            if(!postUrl){
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            window.open(postUrl, "_blank", "noopener,noreferrer");
        }, true);
    }

    function isHomeControlVisible(element) {
        return element.isConnected && element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility === "visible" &&
            !element.closest('[aria-hidden="true"], [hidden], [inert]');
    }

    // 旧UI。投稿ツールバーのボタンは候補に含めない。
    function getFollowingTabDefault() {
        const lists = [];
        for(const list of document.querySelectorAll('[role="tablist"]')) {
            if(!isHomeControlVisible(list) || list.closest('article, [role="dialog"], [role="toolbar"], [data-testid="toolBar"]')) continue;
            const snap = list.matches('[data-testid="ScrollSnap-List"]');
            if(!snap && !list.closest('main, header, [role="main"], [data-testid="primaryColumn"]')) continue;
            // モバイルでは primaryColumn の外や別の階層にタブが置かれる場合もある。
            const tabs = Array.from(list.querySelectorAll('[role="tab"][aria-selected]'))
                .filter(tab => tab.closest('[role="tablist"]') === list && isHomeControlVisible(tab));
            if(tabs.length < 2 || tabs.filter(t => t.getAttribute("aria-selected") === "true").length !== 1) continue;
            if(tabs[1].matches('[aria-disabled="true"], [disabled]')) continue;
            lists.push({ snap, tab: tabs[1] });
        }
        const preferred = lists.filter(entry => entry.snap);
        const candidates = preferred.length ? preferred : lists;
        return candidates.length === 1 ? candidates[0].tab : null;
    }

    // モバイルではメニューがダイアログ内に入ることがある。入れ子は一つとして扱う。
    function legacySortSurfaces() {
        const selector = '[role="menu"], [role="dialog"], [data-testid="sheetDialog"], [aria-modal="true"]';
        const visible = Array.from(document.querySelectorAll(selector)).filter(isHomeControlVisible);
        return visible.filter(node => !visible.some(other => other !== node && other.contains(node)));
    }

    function getLegacySortItems(menu) {
        const standard = getLegacyDropdownItems(menu);
        if(standard) return standard;

        // 下部シートにはキャンセルボタンもあるため、単純に2番目のボタンを押さない。
        if(!menu.matches('[role="menu"], [data-testid="sheetDialog"]') &&
            !menu.querySelector('[data-testid="sheetCancel"], [role="menu"], [data-testid="sheetDialog"]')) return null;
        const actions = '[role="menuitem"], [role="menuitemradio"], [role="radio"], button, [role="button"]';
        const rows = Array.from(menu.querySelectorAll(actions)).filter(row =>
            isHomeControlVisible(row) && !row.querySelector(actions) &&
            !row.matches('[data-testid="sheetCancel"], [data-testid="confirmationSheetCancel"]')
        );
        if(rows.length < 2 || rows.length > 3) return null;
        const [first, second, extra] = rows;
        if(first.parentElement !== second.parentElement || first.nextElementSibling !== second ||
            first.getAttribute("role") !== second.getAttribute("role")) return null;
        if(extra && !extra.matches('button, [role="button"]')) return null;
        const pair = [first, second];
        if(pair.some(row => row.closest('a, [disabled], [aria-disabled="true"]') ||
            row.querySelector('a, input, textarea') || !row.textContent.trim())) return null;

        // 旧UIのチェックマーク、または明示的な二択のラジオ項目を確認する。
        const checked = pair.filter(row =>
            row.querySelector('svg path[d^="M9.64 18.952"]') ||
            (row.matches('[role="menuitemradio"], [role="radio"]') &&
                row.getAttribute("aria-checked") === "true")
        );
        if(checked.length !== 1) return null;
        const unchecked = checked[0] === first ? second : first;
        if(unchecked.querySelector("svg")) return null;
        return { latest: second, selected: checked[0] };
    }

    function getLegacyDropdownItems(menu) {
        const dropdowns = menu.querySelectorAll('[data-testid="Dropdown"]');
        if(dropdowns.length !== 1 || !isHomeControlVisible(dropdowns[0])) return null;
        const dropdown = dropdowns[0];
        const items = dropdown.querySelectorAll(':scope > [role="menuitem"]');
        if(dropdown.children.length !== 3 || dropdown.firstElementChild.hasAttribute("role") ||
            items.length !== 2) return null;

        // 見出し + 人気 + 最新。それぞれ本文とチェック用の領域がある。
        for(const item of items) {
            if(!isHomeControlVisible(item) || item.children.length !== 2 ||
                item.firstElementChild.tagName !== "DIV" || item.lastElementChild.tagName !== "DIV" ||
                item.matches('[aria-disabled="true"], a, [disabled]') ||
                item.querySelector('a, button, [role="menu"], [role="menuitem"]')) return null;
        }
        const checked = Array.from(items).filter(item => item.lastElementChild.querySelector("svg"));
        return { latest: items[1], selected: checked.length === 1 ? checked[0] : null };
    }

    let homeWatchStarted = false;
    let homeUI = null;
    let homeInitialized = false;
    let homeVisit = 0;
    const isHomeTimeline = () => X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB && /^\/home\/?$/.test(location.pathname);

    function FollowTabCheck() {
        if(!X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB) return;
        if(!homeWatchStarted) {
            homeWatchStarted = true;
            window.addEventListener("popstate", checkHome);
            window.addEventListener("pageshow", checkHome);
            window.navigation?.addEventListener("currententrychange", checkHome);
            // Navigation API が使えない環境でもURLだけは定期確認する。
            setInterval(checkHome, 500);
        }
        checkHome();
    }

    // ポスト詳細や投稿・返信画面からホームに戻ったときは、手動で選んだタブと並び順を維持する。
    function checkHome() {
        if(!isHomeTimeline()) {
            if(homeUI !== null) {
                homeUI = null;
                ++homeVisit;
            }
            if(!isComposePage() && !/\/(?:status|statuses)\/\d+(?:\/|$)/.test(location.pathname)) {
                homeInitialized = false;
            }
            return;
        }
        if(homeUI === x_update_type_value) return;
        // 初期描画後にUIの自動判定が変わった場合は、正しいUIでやり直す。
        const resume = homeUI === null && homeInitialized;
        homeUI = x_update_type_value;
        if(resume) return;
        homeInitialized = true;
        selectHomeFollowing(++homeVisit, homeUI);
    }

    // 自動で開く旧UIの並べ替えメニューだけを一時的に描画範囲外にする。
    // display / visibility は変えず、Xのレイアウトと既存の判定を維持する。
    function maskLegacySortMenu(active, menus) {
        if(typeof MutationObserver === "undefined" || !document.body ||
            !window.matchMedia?.("(pointer: coarse), (max-width: 768px)").matches) return null;

        const property = "clip-path";
        const mask = "inset(50%)";
        const existing = new Set(menus());
        let masked = null;
        let original = "";
        let priority = "";
        let stopped = false;
        let frame = null;
        const observer = new MutationObserver(update);
        const timeout = setTimeout(stop, 3500);

        function stop() {
            if(stopped) return;
            stopped = true;
            observer.disconnect();
            if(frame !== null) cancelAnimationFrame(frame);
            clearTimeout(timeout);
            restore();
        }

        function restore() {
            if(!masked) return;
            const style = masked.style;
            masked = null;
            if(style.getPropertyValue(property) !== mask || style.getPropertyPriority(property) !== "important") return;
            if(original) style.setProperty(property, original, priority);
            else style.removeProperty(property);
        }

        function update() {
            if(stopped) return;
            if(!active()) return stop();
            const visible = menus();
            if(visible.length > 1) return stop();
            const menu = visible[0];
            if(masked && menu !== masked) restore();
            if(masked) {
                if(!getLegacySortItems(menu)) restore();
                return;
            }
            if(!menu || existing.has(menu)) return;
            const items = getLegacySortItems(menu);
            if(!items?.selected) return;
            masked = menu;
            original = menu.style.getPropertyValue(property);
            priority = menu.style.getPropertyPriority(property);
            menu.style.setProperty(property, mask, "important");
        }

        observer.observe(document.body, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: ["role", "aria-hidden", "data-testid", "hidden", "aria-checked", "d"]
        });
        // レイアウト確定がDOM挿入より遅れる場合は次の描画直前にも確認する。
        function beforePaint() {
            frame = null;
            update();
            if(!stopped && !masked) frame = requestAnimationFrame(beforePaint);
        }
        frame = requestAnimationFrame(beforePaint);
        return stop;
    }

    async function selectHomeFollowing(visit, ui) {
        let cancelled = false;
        let unmask = null;
        const cancel = event => {
            if(!event.isTrusted) return;
            cancelled = true;
            unmask?.();
        };
        const interrupt = ["pointerdown", "touchstart", "keydown", "pagehide"];
        for(const type of interrupt) window.addEventListener(type, cancel, true);
        const active = () => !cancelled && visit === homeVisit && ui === x_update_type_value && isHomeTimeline();
        const menus = legacySortSurfaces;
        const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
        try {
            if(ui === x_update_type.update_2026_12) {
                await selectModernFollowing(active, delay);
                return;
            }
            // タブの再描画中にクリックが既に並べ替えを開いた場合も同じ処理で引き取る。
            let requested = null;
            const latestEnabled = X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB_LATEST_SELECT;
            function clickTab(tab) {
                if(!unmask) unmask = maskLegacySortMenu(active, menus);
                requested = tab;
                tab.click();
            }

            await delay(250);
            let previous = null;
            let clicks = 0;
            let retryAfter = 0;
            let opened = false;
            for(let i = 0; i < 100 && active(); i++) {
                const visible = menus();
                if(visible.length) {
                    if(!requested || visible.length !== 1) return;
                    opened = true;
                    break;
                }
                const tab = getFollowingTabDefault();
                if(tab && tab === previous) {
                    if(tab.getAttribute("aria-selected") === "true") {
                        if(!latestEnabled) return;
                        if(tab.matches('[aria-haspopup="menu"][aria-expanded="false"]')) {
                            clickTab(tab);
                            opened = true;
                            break;
                        }
                        if(requested && tab.matches('[aria-haspopup="menu"][aria-expanded="true"]')) {
                            opened = true;
                            break;
                        }
                    } else if(tab.getAttribute("aria-selected") === "false" && clicks < 2 && i >= retryAfter) {
                        clickTab(tab);
                        clicks++;
                        retryAfter = i + 15;
                    }
                }
                previous = tab;
                await delay(50);
            }
            if(!opened || !active()) return;

            // 画面遷移中はシートが一度外れたり別ノードで作り直されたりする。
            // 毎回、現在表示中の唯一の候補を検証。未確定の項目は押さない。
            let retried = false;
            for(let i = 0; i < 80; i++) {
                if(!active()) return;
                const visible = menus();
                if(visible.length > 1) return;
                if(visible.length) {
                    const current = visible[0];
                    const items = getLegacySortItems(current);
                    if(items) {
                        const tab = getFollowingTabDefault();
                        if(tab && tab.getAttribute("aria-selected") !== "true") {
                            await delay(25);
                            continue;
                        }
                        if(!latestEnabled || (retried && items.selected === items.latest)) break;
                        if(items.selected) {
                            items.latest.click();
                            await delay(200);
                            if(!active()) return;
                            // 再描画で一時的に候補が消えても、すぐに成功とは判定しない。
                            let remaining = null;
                            for(let j = 0; j < 5; j++) {
                                if(!active()) return;
                                const after = menus();
                                if(after.length > 1) return;
                                remaining = after.length ? getLegacySortItems(after[0]) : null;
                                if(remaining?.selected) break;
                                await delay(25);
                            }
                            if(!retried && remaining?.selected && remaining.selected !== remaining.latest) {
                                // 初回クリックがアニメーション中に無視されたときのみ1回再試行。
                                retried = true;
                                await delay(100);
                                continue;
                            }
                            break;
                        }
                    }
                }
                await delay(25);
            }
            if(!active()) return;
            const remaining = menus();
            if(remaining.length !== 1) return;
            const current = remaining[0];
            const opener = getFollowingTabDefault();
            const expanded = opener?.matches('[aria-expanded="true"][aria-selected="true"][aria-haspopup="menu"]');
            // DOMを判別できないとき、他の項目はクリックせず、開いたタブ自身で閉じる。
            if(!getLegacySortItems(current)) {
                if(expanded && requested === opener && current.matches('[data-testid="sheetDialog"]')) opener.click();
                return;
            }
            const menu = current;
            const stillOpen = () => active() && isHomeControlVisible(menu) &&
                menus().length === 1 && menus()[0] === menu && getLegacySortItems(menu);
            const target = menu.contains(document.activeElement) ? document.activeElement : menu;
            target.dispatchEvent(new KeyboardEvent("keydown", {
                key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true
            }));
            await delay(150);
            if(!stillOpen()) return;
            const closeTab = getFollowingTabDefault();
            if(closeTab?.matches('[aria-expanded="true"][aria-selected="true"][aria-haspopup="menu"]')) {
                closeTab.click();
            } else {
                const cancelButton = menu.querySelector('[data-testid="sheetCancel"]');
                if(cancelButton && isHomeControlVisible(cancelButton)) cancelButton.click();
            }
            if(unmask) await delay(150);
        } finally {
            unmask?.();
            for(const type of interrupt) window.removeEventListener(type, cancel, true);
        }
    }

    function getFollowingTab2026_12() {
        const tabs = Array.from(document.querySelectorAll('[role="tab"][aria-selected]')).filter(tab =>
            !tab.closest('article, [role="dialog"], [role="toolbar"], [aria-disabled="true"], [disabled]') &&
            isHomeControlVisible(tab)
        );
        const pinned = tabs.filter(tab => tab.dataset.pinnedTimeline === "following");
        if(pinned.length) return pinned.length === 1 ? pinned[0] : null;

        // 画面遷移中は別ページのタブ列が残るため、単純に2番目のタブを押さない。
        const candidates = tabs.filter(tab => {
            const list = tab.closest('[role="tablist"]');
            if(!list?.closest('main, header') || tab.dataset.pinnedTimeline === "for-you") return false;
            return (tab.matches('[aria-haspopup="menu"]') && list.querySelector('[data-pinned-timeline="for-you"]')) ||
                /^(フォロー中|Following)(?:\s*\1)?$/i.test(tab.ariaLabel?.trim() || tab.innerText.trim());
        });
        return candidates.length === 1 ? candidates[0] : null;
    }

    async function selectModernFollowing(active, delay) {
        let previous = null;
        let selectedSince = null;
        let clicks = 0;
        let retryAfter = 0;
        const latest = X_OPTION.DEFAULT_SELECTED_FOLLOW_TAB_LATEST_SELECT;
        // 初期HTMLのボタンは、X側がクリックを受け付ける前に表示されることがある。
        // 再描画後も同じタブが選択状態を維持していることを確認してから完了する。
        for(let i = 0; i < 100; i++) {
            await delay(100);
            if(!active()) return;
            const tab = getFollowingTab2026_12();
            if(!tab || tab !== previous) {
                previous = tab;
                selectedSince = null;
                continue;
            }
            if(tab.getAttribute("aria-expanded") === "true") return;
            if(tab.getAttribute("aria-selected") === "true") {
                selectedSince ??= i;
                if(i - selectedSince < 5) continue;
                if(!latest) return;
                if(!tab.id || !tab.matches('[aria-haspopup="menu"]')) continue;
                tab.click();
                await selectModernLatest(tab, active, delay);
                return;
            }
            selectedSince = null;
            if(tab.getAttribute("aria-selected") === "false" && clicks < 4 && i >= retryAfter) {
                tab.click();
                clicks++;
                // 反映待ちの二重クリックで並べ替えを開かないよう、再試行の間隔を広げる。
                retryAfter = i + 6 * clicks;
            }
        }
    }

    async function selectModernLatest(opener, active, delay) {
        for(let i = 0; i < 40; i++) {
            await delay(50);
            if(!active()) return;
            // メニュー表示中に背面のタブがaria-hiddenになる場合がある。
            const tab = opener.isConnected ? opener : getFollowingTab2026_12();
            if(!tab?.id || tab.getAttribute("aria-selected") !== "true") continue;
            const menu = document.querySelector('[role="menu"][aria-labelledby~="' + CSS.escape(tab.id) + '"]');
            if(!menu || !isHomeControlVisible(menu)) continue;
            const items = menu.querySelectorAll('[role="menuitemradio"], [role="menuitem"]');
            if(items.length !== 2 || !isHomeControlVisible(items[0])) continue;
            // 新UIの並びは「最新」「人気」。すでに最新なら選び直さず閉じる。
            if(items[0].getAttribute("aria-checked") === "true") {
                menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
            } else {
                items[0].click();
            }
            return;
        }
    }

    function showCustomConfirmDialog(displayText, resultUrl, callback){
        let existingDialog = document.getElementById('ndRmlbG_cd');
        if(existingDialog){
            existingDialog.remove();
        }

        let dialogOverlay = document.createElement('div');
        dialogOverlay.id = 'ndRmlbG_cd';
        dialogOverlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.35);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
        `;

        let dialogBox = document.createElement('div');
        dialogBox.style.cssText = `
            background: #fffaf3;
            border: 2px solid #f6c97f;
            border-radius: 16px;
            box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
            max-width: 500px;
            width: 90%;
            padding: 24px;
            max-height: 80vh;
            overflow-y: auto;
        `;

        let titleEl = document.createElement('h2');
        titleEl.textContent = '【X検索ミュートツール】';
        titleEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 18px;
            font-weight: 600;
            color: #0f1419;
        `;

        let messageEl = document.createElement('p');
        messageEl.textContent = '注意: 表示されているURLと移動先が異なります。';
        messageEl.style.cssText = `
            margin: 0 0 16px 0;
            font-size: 14px;
            color: #b45309;
            line-height: 1.5;
            display: flex;
            align-items: center;
            gap: 8px;
        `;
        messageEl.prepend('⚠️');

        let urlInfoEl = document.createElement('div');
        urlInfoEl.style.cssText = `
            background: #f7f9fa;
            border-radius: 12px;
            padding: 12px;
            margin: 0 0 16px 0;
            font-size: 13px;
            color: #0f1419;
        `;

        let displayUrlEl = document.createElement('div');
        displayUrlEl.style.cssText = 'margin-bottom: 8px;';
        let displayTitle = document.createElement('strong');
        displayTitle.textContent = '表示URL:';
        let displayBr = document.createElement('br');
        let displaySpan = document.createElement('span');
        displaySpan.style.cssText = 'word-break: break-all; color: #9a3412; padding: 6px 8px; border-radius: 8px; display: inline-block; font-weight: 600;';
        displaySpan.textContent = displayText;
        displayUrlEl.appendChild(displayTitle);
        displayUrlEl.appendChild(displayBr);
        displayUrlEl.appendChild(displaySpan);

        let resultUrlEl = document.createElement('div');
        let resultTitle = document.createElement('strong');
        resultTitle.textContent = '移動先:';
        let resultBr = document.createElement('br');
        let resultSpan = document.createElement('span');
        resultSpan.style.cssText = 'word-break: break-all; color: #9a3412; padding: 6px 8px; border-radius: 8px; display: inline-block; font-weight: 600;';
        resultSpan.textContent = resultUrl;
        resultUrlEl.appendChild(resultTitle);
        resultUrlEl.appendChild(resultBr);
        resultUrlEl.appendChild(resultSpan);

        urlInfoEl.appendChild(displayUrlEl);
        urlInfoEl.appendChild(resultUrlEl);

        // セーフリストチェックボックス
        let checkboxContainer = document.createElement('label');
        checkboxContainer.style.cssText = `
            display: flex;
            align-items: center;
            margin: 0 0 20px 0;
            cursor: pointer;
            font-size: 13px;
            color: #1b2025ff;
        `;

        let checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.style.cssText = `
            margin-right: 8px;
            cursor: pointer;
            width: 16px;
            height: 16px;
        `;

        let checkboxLabel = document.createElement('span');
        let labelText = document.createElement('span');
        labelText.textContent = '【' + getDomain(resultUrl) + '】では今後ダイアログを表示しない';
        let labelBr = document.createElement('br');
        let labelSubText = document.createElement('span');
        labelSubText.textContent = '（設定のセーフリストに追加）';
        checkboxLabel.appendChild(labelText);
        checkboxLabel.appendChild(labelBr);
        checkboxLabel.appendChild(labelSubText);

        checkboxContainer.appendChild(checkbox);
        checkboxContainer.appendChild(checkboxLabel);

        // ボタンコンテナ
        let buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = `
            display: flex;
            gap: 12px;
            justify-content: flex-end;
        `;

        // キャンセルボタン
        let cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'キャンセル';
        cancelBtn.style.cssText = `
            padding: 10px 20px;
            border: 1px solid #cfd9de;
            background: white;
            color: #0f1419;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: background 0.2s;
        `;
        cancelBtn.onmouseover = function(){
            this.style.background = '#f7f9fa';
        };
        cancelBtn.onmouseout = function(){
            this.style.background = 'white';
        };
        cancelBtn.onclick = function(){
            dialogOverlay.remove();
            callback(false, false);
        };

        // 移動ボタン
        let confirmBtn = document.createElement('button');
        confirmBtn.textContent = '移動する';
        confirmBtn.style.cssText = `
            padding: 10px 20px;
            border: none;
            background: #1d9bf0;
            color: white;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s;
        `;
        confirmBtn.onmouseover = function(){
            this.style.background = '#1a8cd8';
        };
        confirmBtn.onmouseout = function(){
            this.style.background = '#1d9bf0';
        };
        confirmBtn.onclick = function(){
            dialogOverlay.remove();
            callback(true, checkbox.checked);
        };

        buttonContainer.appendChild(cancelBtn);
        buttonContainer.appendChild(confirmBtn);

        // ダイアログの構成
        dialogBox.appendChild(titleEl);
        dialogBox.appendChild(messageEl);
        dialogBox.appendChild(urlInfoEl);
        dialogBox.appendChild(checkboxContainer);
        dialogBox.appendChild(buttonContainer);

        // オーバーレイに追加
        dialogOverlay.appendChild(dialogBox);

        // ページに追加
        document.body.appendChild(dialogOverlay);

        // Escキーでキャンセル
        let escapeHandler = function(e){
            if(e.key === 'Escape'){
                document.removeEventListener('keydown', escapeHandler);
                dialogOverlay.remove();
                callback(false, false);
            }
        };
        document.addEventListener('keydown', escapeHandler);

        // オーバーレイクリックでキャンセル
        dialogOverlay.addEventListener('click', function(e){
            if(e.target === dialogOverlay){
                document.removeEventListener('keydown', escapeHandler);
                dialogOverlay.remove();
                callback(false, false);
            }
        });
    }

    function escapeHtml(text){
        if(!text){ return ""; }
        let map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"']/g, function(m){
            return map[m];
        });
    }

    /*
     * リンクカードのセーフリストにドメインを追加して保存します
     * X_OPTIONはページ読み込み時点の内容のため、他画面での変更を巻き戻さないよう保存済みの内容を読み直して更新します
     * - domain: 追加するドメイン
     * - Return: なし
     */
    function addDomainToSafelist(domain){
        if(!X_OPTION.LINK_CARD_URL_SAFE || X_OPTION.LINK_CARD_URL_SAFE.includes(domain)){
            return;
        }
        X_OPTION.LINK_CARD_URL_SAFE.push(domain);

        chrome.storage.local.get(["XFILTER_OPTION"]).then((result) => {
            let r;
            try{
                r = JSON.parse(result.XFILTER_OPTION);
            } catch(e){
                r = {};
            }
            if(r == void 0 || r == null){ r = {}; }

            let safeDomainList = getOptionPram(r.LINK_CARD_URL_SAFE, [], TYPE_ARRAY);
            if(!safeDomainList.includes(domain)){
                safeDomainList.push(domain);
            }
            r.LINK_CARD_URL_SAFE = safeDomainList;

            chrome.storage.local.set({"XFILTER_OPTION": JSON.stringify(r)});
        });
    }

    /* 渡されたテキスト要素から日本語（ひらがな／カタカナ／漢字）の割合を返却 */
    function getJapaneseRatio(textElement) {
        if (!textElement || textElement.nodeType !== Node.ELEMENT_NODE) {
            return 0;
        }
        const clone = textElement.cloneNode(true);
        const links = clone.querySelectorAll('a');
        links.forEach(link => link.remove());
        let text = '';
        const walk = (node) => {
            if (!node) return;
            if (node.nodeType === Node.TEXT_NODE) {
                text += node.textContent;
                return;
            }
            if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.tagName === 'IMG') {
                    const alt = node.getAttribute('alt') || '';
                    text += alt;
                    return;
                }
            }
            for (let i = 0; i < node.childNodes.length; i++) {
                walk(node.childNodes[i]);
            }
        };
        walk(clone);
        text = text.replace(/\n/g, '');
        
        if (text.length === 0) {
            return 0;
        }
        
        return japaneseRatio(text);
    }

    /* 渡されたテキストから日本語（ひらがな／カタカナ／漢字）の割合を返却 */
    function japaneseRatio(text) {
        if (!text) {
            return 100;
        }
        const japaneseChars = text.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/g);
        const japaneseCount = japaneseChars ? japaneseChars.length : 0;
        const ratio = Math.floor((japaneseCount / text.length) * 100);
        return ratio;
    }

    function postBlockCounterReset() {
        hiddenPosts.clear();
        hiddenListDirty = true;
        countedReplyIds.clear();
        replyCounts.clear();
    }

    /* 検索用に変換 */
    /* 大文字に統一、ひらがなをカタカナに変換 */
    function searchWordConversion(text) { 
        return hanKanaToZenKana(hiraToKana(toHalfWidth(text).toUpperCase())).trim().replace(/^['"]|['"]$/g, '');
    }

    /* 全角英数字を半角に変換 */
    function toHalfWidth(str) {
        str = str.replace(/[Ａ-Ｚａ-ｚ０-９]/g, function(s) {
            return String.fromCharCode(s.charCodeAt(0) - 0xFEE0);
        });
        return str;
    }

    /* 半角カタカナを全角カタカナに変換 */
    function hanKanaToZenKana(text) {
        var kanaMap = {
            'ｶﾞ': 'ガ', 'ｷﾞ': 'ギ', 'ｸﾞ': 'グ', 'ｹﾞ': 'ゲ', 'ｺﾞ': 'ゴ',
            'ｻﾞ': 'ザ', 'ｼﾞ': 'ジ', 'ｽﾞ': 'ズ', 'ｾﾞ': 'ゼ', 'ｿﾞ': 'ゾ',
            'ﾀﾞ': 'ダ', 'ﾁﾞ': 'ヂ', 'ﾂﾞ': 'ヅ', 'ﾃﾞ': 'デ', 'ﾄﾞ': 'ド',
            'ﾊﾞ': 'バ', 'ﾋﾞ': 'ビ', 'ﾌﾞ': 'ブ', 'ﾍﾞ': 'ベ', 'ﾎﾞ': 'ボ',
            'ﾊﾟ': 'パ', 'ﾋﾟ': 'ピ', 'ﾌﾟ': 'プ', 'ﾍﾟ': 'ペ', 'ﾎﾟ': 'ポ',
            'ｳﾞ': 'ヴ', 'ﾜﾞ': 'ヷ', 'ｦﾞ': 'ヺ',
            'ｱ': 'ア', 'ｲ': 'イ', 'ｳ': 'ウ', 'ｴ': 'エ', 'ｵ': 'オ',
            'ｶ': 'カ', 'ｷ': 'キ', 'ｸ': 'ク', 'ｹ': 'ケ', 'ｺ': 'コ',
            'ｻ': 'サ', 'ｼ': 'シ', 'ｽ': 'ス', 'ｾ': 'セ', 'ｿ': 'ソ',
            'ﾀ': 'タ', 'ﾁ': 'チ', 'ﾂ': 'ツ', 'ﾃ': 'テ', 'ﾄ': 'ト',
            'ﾅ': 'ナ', 'ﾆ': 'ニ', 'ﾇ': 'ヌ', 'ﾈ': 'ネ', 'ﾉ': 'ノ',
            'ﾊ': 'ハ', 'ﾋ': 'ヒ', 'ﾌ': 'フ', 'ﾍ': 'ヘ', 'ﾎ': 'ホ',
            'ﾏ': 'マ', 'ﾐ': 'ミ', 'ﾑ': 'ム', 'ﾒ': 'メ', 'ﾓ': 'モ',
            'ﾔ': 'ヤ', 'ﾕ': 'ユ', 'ﾖ': 'ヨ',
            'ﾗ': 'ラ', 'ﾘ': 'リ', 'ﾙ': 'ル', 'ﾚ': 'レ', 'ﾛ': 'ロ',
            'ﾜ': 'ワ', 'ｦ': 'ヲ', 'ﾝ': 'ン',
            'ｧ': 'ァ', 'ｨ': 'ィ', 'ｩ': 'ゥ', 'ｪ': 'ェ', 'ｫ': 'ォ',
            'ｯ': 'ッ', 'ｬ': 'ャ', 'ｭ': 'ュ', 'ｮ': 'ョ',
            '｡': '。', '､': '、', 'ｰ': 'ー', '｢': '「', '｣': '」', '･': '・'
        };
        var reg = new RegExp('(' + Object.keys(kanaMap).join('|') + ')', 'g');
        return text.replace(reg, function (match) {
            return kanaMap[match];
        }).replace(/ﾞ/g, '゛').replace(/ﾟ/g, '゜');
    }

    function hiraToKana(text) {
        return text.replace(/[\u3041-\u3096]/g, function(s){
        return String.fromCharCode(s.charCodeAt(0) + 0x60);
        });
    }

    TwitterSearchBlockMain();
