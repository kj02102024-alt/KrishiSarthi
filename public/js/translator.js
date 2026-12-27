/**
 * KrishiSarthi Multilingual Translation Manager (i18n)
 * Provides instant client-side translations for 9 Indian languages
 * with local storage persistence and AI backend fallback.
 */
(function () {
  const STORAGE_KEY = "ks_lang";

  // Pre-compiled translation dictionary for instant offline-first rendering
  const DICTIONARY = {
    en: {
      // Navigation
      nav_dashboard: "Dashboard",
      nav_localmarket: "Local Market",
      nav_marketplace: "Wholesale Hub",
      nav_demands: "Buyer Demands",
      nav_grouping: "Logistics & Freight",
      nav_orders: "Track Orders",
      nav_mandi: "Mandi Rates",
      nav_profile: "My Profile",
      // Section Titles
      dash_title: "Direct Farm Trade & Pooled Freight",
      dash_subtitle: "Connect directly with buyers, save 25% on combined truck rentals, and verify transactions via secure escrow.",
      local_market_title: "Local Daily Market",
      wholesale_title: "Wholesale Crop Lots",
      buyer_demands_title: "Buyer Demand Hub",
      logistics_title: "Pooled Rural Freight & Fleet Dispatch",
      orders_title: "Order Tracking",
      mandi_title: "Live Mandi Prices",
      profile_title: "My Active Listings & Orders",
      // Modals & Actions
      edit_listing_title: "Edit Listing",
      logistics_book_title: "Book Freight Transport",
      buy_modal_title: "Escrow Direct Purchase",
      refresh_orders: "Refresh Orders",
      no_orders_yet: "No Orders Tracked Yet",
      // Stepper & Statuses
      stg_order_placed: "Order Placed",
      stg_dispatched: "Dispatched",
      stg_in_transit: "In Transit",
      stg_delivered: "Delivered",
      // Booking Modes
      mode_shared: "Shared (Freight Pooling)",
      mode_individual: "Individual (Private Truck)",
      pool_title: "Nearby Farmers Pooling for Wholesale Markets",
      pool_subtitle: "Group together with nearby farmers to fulfill large bulk orders and cut transport costs up to 35%",
      pool_btn: "Nearby Farmers Pooling",
      pool_create_btn: "Create Pool & Proceed to Wholesale",
      pool_combined_vol: "Combined Total Volume",
      pool_savings: "Estimated Freight Savings",
      optional: "optional",
      required: "required",
      pool_target_market: "Target Wholesale Mandi",
      pool_select_farmer: "Select for Pooling",
      pool_selected: "Selected for Pool",
      pool_filter_crop: "Filter by Crop Type",
      pool_my_qty: "My Harvest Contribution (Quintals)",
      pool_active_title: "Formed Wholesale Farmer Pools",
      crop_name_lbl: "Produce / Crop Name",
      quantity_lbl: "Quantity",
      price_lbl: "Price in ₹",
      location_lbl: "Location / Mandi Hub",
      btn_cancel: "Cancel",
      btn_save_changes: "Save Changes",
      lbl_booking_mode: "Select Booking Mode",
      mode_shared_desc: "Pool truck space. Pay per quintal. Save ~25%.",
      mode_individual_desc: "Hire entire dedicated vehicle exclusively for direct dispatch.",
      lbl_pickup_farm: "Pickup Farm / Hub",
      lbl_drop_mandi: "Drop Mandi / Market",
      lbl_crop_type: "Produce / Crop Type",
      lbl_weight_payload: "Weight / Payload (Quintals)",
      lbl_pickup_date: "Pickup Date",
      lbl_est_cost: "Estimated Freight Cost",
      btn_confirm_logistics: "Confirm Logistics Booking",
      orders_subtitle: "Track live order status, shipment milestones, and bank escrow payment release.",
      no_orders_desc: "Place an order from Local Market or Wholesale Hub to track delivery status here.",
      btn_explore_market: "Explore Local Market",
      lbl_produce_item: "Produce Item",
      lbl_escrow_amt: "Escrow Amount",
      lbl_parties_dest: "Parties & Destination",
      lbl_escrow_secured: "Escrow Secured",
      btn_update_status: "Update",
    },
    hi: {
      nav_dashboard: "डैशबोर्ड",
      nav_localmarket: "स्थानीय बाज़ार",
      nav_marketplace: "थोक केंद्र",
      nav_demands: "खरीदार की मांग",
      nav_grouping: "लॉजिस्टिक्स और माल ढुलाई",
      nav_orders: "ऑर्डर ट्रैकिंग",
      nav_mandi: "मंडी भाव",
      nav_profile: "मेरी प्रोफ़ाइल",
      dash_title: "प्रत्यक्ष कृषि व्यापार और सामूहिक माल ढुलाई",
      dash_subtitle: "खरीदारों से सीधे जुड़ें, संयुक्त ट्रक किराए पर 25% बचाएं, और सुरक्षित एस्क्रो के माध्यम से लेनदेन सत्यापित करें।",
      local_market_title: "स्थानीय दैनिक बाज़ार",
      wholesale_title: "थोक फसल लॉट",
      buyer_demands_title: "खरीदार मांग केंद्र",
      logistics_title: "सामूहिक ग्रामीण माल ढुलाई और बेड़े का प्रेषण",
      orders_title: "ऑर्डर ट्रैकिंग",
      mandi_title: "लाइव मंडी भाव",
      profile_title: "मेरी सक्रिय लिस्टिंग और ऑर्डर",
      edit_listing_title: "लिस्टिंग संपादित करें",
      logistics_book_title: "माल ढुलाई बुक करें",
      buy_modal_title: "एस्क्रो सीधी खरीद",
      refresh_orders: "ऑर्डर रीफ्रेश करें",
      no_orders_yet: "अभी तक कोई ऑर्डर ट्रैक नहीं हुआ",
      stg_order_placed: "ऑर्डर दिया गया",
      stg_dispatched: "डिस्पैच हुआ",
      stg_in_transit: "रास्ते में है",
      stg_delivered: "वितरित हुआ",
      mode_shared: "साझा (माल ढुलाई पूलिंग)",
      mode_individual: "व्यक्तिगत (निजी ट्रक)",
      pool_title: "थोक बाज़ार हेतु किसान पूलिंग",
      pool_subtitle: "निकटवर्ती किसानों के साथ मिलकर बड़े ऑर्डर पूरे करें और परिवहन लागत में 35% तक बचाएं",
      pool_btn: "निकटवर्ती किसान पूलिंग",
      pool_create_btn: "पूल बनाएं और थोक बाजार में आगे बढ़ें",
      pool_combined_vol: "कुल संयुक्त मात्रा",
      pool_savings: "अनुमानित भाड़ा बचत",
      pool_target_market: "गंतव्य थोक मंडी",
      pool_select_farmer: "पूलिंग हेतु चुनें",
      pool_selected: "पूल में शामिल",
      pool_filter_crop: "फसल अनुसार खोजें",
      pool_my_qty: "मेरी फसल योगदान (क्विंटल)",
      pool_active_title: "सक्रिय थोक किसान पूल",
      crop_name_lbl: "फसल / उपज का नाम",
      quantity_lbl: "मात्रा",
      price_lbl: "कीमत ₹ में",
      location_lbl: "स्थान / मंडी केंद्र",
      btn_cancel: "रद्द करें",
      btn_save_changes: "बदलाव सहेजें",
      lbl_booking_mode: "बुकिंग मोड चुनें",
      mode_shared_desc: "ट्रक स्पेस साझा करें। प्रति क्विंटल भुगतान करें। ~25% बचाएं।",
      mode_individual_desc: "सीधे प्रेषण के लिए पूरा निजी वाहन बुक करें।",
      lbl_pickup_farm: "पिकअप फार्म / गांव",
      lbl_drop_mandi: "ड्रॉप मंडी / गंतव्य",
      lbl_crop_type: "फसल / उपज प्रकार",
      lbl_weight_payload: "वजन (क्विंटल में)",
      lbl_pickup_date: "पिकअप तारीख",
      lbl_est_cost: "अनुमानित भाड़ा लागत",
      btn_confirm_logistics: "लॉजिस्टिक्स बुकिंग सुनिश्चित करें",
      orders_subtitle: "लाइव ऑर्डर स्थिति, शिपमेंट मील के पत्थर और बैंक एस्क्रो भुगतान रिलीज ट्रैक करें।",
      no_orders_desc: "यहां डिलीवरी स्थिति ट्रैक करने के लिए स्थानीय बाजार या थोक केंद्र से ऑर्डर करें।",
      btn_explore_market: "स्थानीय बाज़ार देखें",
      lbl_produce_item: "उत्पाद",
      lbl_escrow_amt: "एस्क्रो राशि",
      lbl_parties_dest: "पक्ष और गंतव्य",
      lbl_escrow_secured: "एस्क्रो सुरक्षित",
      btn_update_status: "अपडेट करें",
    },
    pb: {
      nav_dashboard: "ਡੈਸ਼ਬੋਰਡ",
      nav_localmarket: "ਸਥਾਨਕ ਮੰਡੀ",
      nav_marketplace: "ਥੋਕ ਹੱਬ",
      nav_demands: "ਖਰੀਦਦਾਰ ਮੰਗ",
      nav_grouping: "ਲੌਜਿਸਟਿਕਸ ਅਤੇ ਭਾੜਾ",
      nav_orders: "ਆਰਡਰ ਟ੍ਰੈਕਿੰਗ",
      nav_mandi: "ਮੰਡੀ ਦਰਾਂ",
      nav_profile: "ਮੇਰੀ ਪ੍ਰੋਫਾਈਲ",
      dash_title: "ਸਿੱਧਾ ਖੇਤੀ ਵਪਾਰ ਅਤੇ ਸਾਂਝੀ ਢੋਆ-ਢੁਆਈ",
      dash_subtitle: "ਖਰੀਦਦਾਰਾਂ ਨਾਲ ਸਿੱਧਾ ਜੁੜੋ, ਟਰੱਕ ਕਿਰਾਏ 'ਤੇ 25% ਬਚਾਓ, ਅਤੇ ਸੁਰੱਖਿਅਤ ਐਸਕਰੋ ਦੁਆਰਾ ਲੈਣ-ਦੇਣ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ।",
      local_market_title: "ਸਥਾਨਕ ਰੋਜ਼ਾਨਾ ਮੰਡੀ",
      wholesale_title: "ਥੋਕ ਫ਼ਸਲ ਲਾਟ",
      buyer_demands_title: "ਖਰੀਦਦਾਰ ਮੰਗ ਕੇਂਦਰ",
      logistics_title: "ਸਾਂਝੀ ਪੇਂਡੂ ਭਾੜਾ ਸੇਵਾ",
      orders_title: "ਆਰਡਰ ਟ੍ਰੈਕਿੰਗ",
      mandi_title: "ਲਾਈਵ ਮੰਡੀ ਦਰਾਂ",
      profile_title: "ਮੇਰੀਆਂ ਸੂਚੀਆਂ ਅਤੇ ਆਰਡਰ",
      edit_listing_title: "ਸੂਚੀ ਸੋਧੋ",
      logistics_book_title: "ਭਾੜਾ ਬੁੱਕ ਕਰੋ",
      buy_modal_title: "ਐਸਕਰੋ ਸਿੱਧੀ ਖਰੀਦ",
      refresh_orders: "ਆਰਡਰ ਰਿਫ੍ਰੈਸ਼ ਕਰੋ",
      no_orders_yet: "ਕੋਈ ਆਰਡਰ ਨਹੀਂ ਮਿਲਿਆ",
      stg_order_placed: "ਆਰਡਰ ਦਿੱਤਾ ਗਿਆ",
      stg_dispatched: "ਭੇਜਿਆ ਗਿਆ",
      stg_in_transit: "ਰਸਤੇ ਵਿੱਚ ਹੈ",
      stg_delivered: "ਪਹੁੰਚ ਗਿਆ",
      mode_shared: "ਸਾਂਝਾ (ਪੂਲਿੰਗ)",
      mode_individual: "ਨਿੱਜੀ (ਪੂਰਾ ਵਾਹਨ)",
      pool_title: "ਥੋਕ ਮੰਡੀਆਂ ਲਈ ਕਿਸਾਨ ਪੂਲਿੰਗ",
      pool_subtitle: "ਨੇੜਲੇ ਕਿਸਾਨਾਂ ਨਾਲ ਰਲ ਕੇ ਥੋਕ ਆਰਡਰ ਪੂਰੇ ਕਰੋ ਅਤੇ ਭਾੜੇ ਵਿੱਚ 35% ਤੱਕ ਬਚਾਓ",
      pool_btn: "ਨੇੜਲੇ ਕਿਸਾਨਾਂ ਦੀ ਪੂਲਿੰਗ",
      pool_create_btn: "ਪੂਲ ਬਣਾਓ ਅਤੇ ਥੋਕ ਵਿੱਚ ਅੱਗੇ ਵਧੋ",
      pool_combined_vol: "ਕੁੱਲ ਇਕੱਠੀ ਮਾਤਰਾ",
      pool_savings: "ਅਨੁਮਾਨਿਤ ਭਾੜਾ ਬਚਤ",
      pool_target_market: "ਟੀਚਾ ਥੋਕ ਮੰਡੀ",
      pool_select_farmer: "ਪੂਲਿੰਗ ਲਈ ਚੁਣੋ",
      pool_selected: "ਪੂਲ ਵਿੱਚ ਸ਼ਾਮਲ",
      pool_filter_crop: "ਫ਼ਸਲ ਅਨੁਸਾਰ ਖੋਜੋ",
      pool_my_qty: "ਮੇਰਾ ਫ਼ਸਲੀ ਯੋਗਦਾਨ (ਕਵਿੰਟਲ)",
      pool_active_title: "ਸਰਗਰਮ ਕਿਸਾਨ ਪੂਲ",
      crop_name_lbl: "ਫ਼ਸਲ ਦਾ ਨਾਮ",
      quantity_lbl: "ਮਾਤਰਾ",
      price_lbl: "ਕੀਮਤ ₹ ਵਿੱਚ",
      location_lbl: "ਸਥਾਨ / ਮੰਡੀ",
      btn_cancel: "ਰੱਦ ਕਰੋ",
      btn_save_changes: "ਤਬਦੀਲੀਆਂ ਸਾਂਭੋ",
      lbl_booking_mode: "ਬੁਕਿੰਗ ਮੋਡ ਚੁਣੋ",
      mode_shared_desc: "ਟਰੱਕ ਸਪੇਸ ਸਾਂਝੀ ਕਰੋ। ਪ੍ਰਤੀ ਕਵਿੰਟਲ ਭੁਗਤਾਨ ਕਰੋ। ~25% ਬਚਾਓ।",
      mode_individual_desc: "ਸਿੱਧੇ ਭੇਜਣ ਲਈ ਪੂਰਾ ਨਿੱਜੀ ਵਾਹਨ ਬੁੱਕ ਕਰੋ।",
      lbl_pickup_farm: "ਪਿਕਅੱਪ ਖੇਤ / ਪਿੰਡ",
      lbl_drop_mandi: "ਡ੍ਰੌਪ ਮੰਡੀ",
      lbl_crop_type: "ਫ਼ਸਲ ਦੀ ਕਿਸਮ",
      lbl_weight_payload: "ਭਾਰ (ਕਵਿੰਟਲ ਵਿੱਚ)",
      lbl_pickup_date: "ਚੁੱਕਣ ਦੀ ਮਿਤੀ",
      lbl_est_cost: "ਅਨੁਮਾਨਿਤ ਖਰਚਾ",
      btn_confirm_logistics: "ਸਾਰੀਆਂ ਬੁਕਿੰਗਾਂ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ",
      orders_subtitle: "ਲਾਈਵ ਆਰਡਰ ਸਥਿਤੀ ਅਤੇ ਐਸਕਰੋ ਭੁਗਤਾਨ ਟ੍ਰੈਕ ਕਰੋ।",
      no_orders_desc: "ਸਥਾਨਕ ਮੰਡੀ ਜਾਂ ਥੋਕ ਹੱਬ ਤੋਂ ਆਰਡਰ ਕਰੋ।",
      btn_explore_market: "ਸਥਾਨਕ ਮੰਡੀ ਦੇਖੋ",
      lbl_produce_item: "ਫ਼ਸਲ ਵਸਤੂ",
      lbl_escrow_amt: "ਐਸਕਰੋ ਰਕਮ",
      lbl_parties_dest: "ਧਿਰਾਂ ਅਤੇ ਮੰਜ਼ਿਲ",
      lbl_escrow_secured: "ਐਸਕਰੋ ਸੁਰੱਖਿਅਤ",
      btn_update_status: "ਅੱਪਡੇਟ ਕਰੋ",
    },
    mr: {
      nav_dashboard: "डॅशबोर्ड",
      nav_localmarket: "स्थानिक बाजार",
      nav_marketplace: "घाऊक केंद्र",
      nav_demands: "खरेदीदार मागणी",
      nav_grouping: "लॉजिस्टिक्स आणि वाहतूक",
      nav_orders: "ऑर्डर ट्रॅकिंग",
      nav_mandi: "मंडी दर",
      nav_profile: "माझी प्रोफाइल",
      dash_title: "थेट शेतमाल व्यापार आणि सामूहिक वाहतूक",
      dash_subtitle: "खरेदीदारांशी थेट जोडा, ट्रक भाड्यात 25% बचत करा आणि सुरक्षित एस्क्रो व्यवहार करा.",
      local_market_title: "स्थानिक दैनिक बाजार",
      wholesale_title: "घाऊक पीक लॉट",
      buyer_demands_title: "खरेदीदार मागणी केंद्र",
      logistics_title: "सामूहिक ग्रामीण मालवाहतूक",
      orders_title: "ऑर्डर ट्रॅकिंग",
      mandi_title: "थेट मंडी दर",
      profile_title: "माझ्या सक्रिय याद्या आणि ऑर्डर्स",
      edit_listing_title: "नोंदणी संपादित करा",
      logistics_book_title: "वाहतूक बुक करा",
      buy_modal_title: "एस्क्रो थेट खरेदी",
      refresh_orders: "ऑर्डर्स रीफ्रेश करा",
      no_orders_yet: "अद्याप कोणतीही ऑर्डर नाही",
      stg_order_placed: "ऑर्डर दिली",
      stg_dispatched: "पाठवले",
      stg_in_transit: "मार्गावर आहे",
      stg_delivered: "पोहोचले",
      mode_shared: "सामूहिक (पूलिंग)",
      mode_individual: "वैयक्तिक (खाजगी वाहन)",
      pool_title: "घाऊक बाजारासाठी शेतकरी पूलिंग",
      pool_subtitle: "जवळपासच्या शेतकऱ्यांशी एकत्र येऊन वाहतूक खर्चात 35% पर्यंत बचत करा",
      pool_btn: "जवळपासच्या शेतकरी पूलिंग",
      pool_create_btn: "पूल तयार करा आणि घाऊक विक्रीकडे जा",
      pool_combined_vol: "एकूण एकत्रित प्रमाण",
      pool_savings: "अंदाजे वाहतूक बचत",
      pool_target_market: "लक्ष्य घाऊक मंडी",
      pool_select_farmer: "पूलिंगसाठी निवडा",
      pool_selected: "पूलमध्ये समाविष्ट",
      pool_filter_crop: "पिकानुसार शोधा",
      pool_my_qty: "माझे पीक योगदान (क्विंटल)",
      pool_active_title: "सक्रिय शेतकरी पूल",
      crop_name_lbl: "पीक / शेतमालाचे नाव",
      quantity_lbl: "प्रमाण",
      price_lbl: "किंमत ₹ मध्ये",
      location_lbl: "ठिकाण / मंडी",
      btn_cancel: "रद्द करा",
      btn_save_changes: "बदल जतन करा",
      lbl_booking_mode: "बुकिंग पद्धत निवडा",
      mode_shared_desc: "ट्रक जागा सामायिक करा. प्रति क्विंटल पैसे द्या. ~25% वाचवा.",
      mode_individual_desc: "थेट वाहतुकीसाठी संपूर्ण खाजगी वाहन भाड्याने घ्या.",
      lbl_pickup_farm: "पिकअप फार्म / गाव",
      lbl_drop_mandi: "ड्रॉप मंडी",
      lbl_crop_type: "पिकाचा प्रकार",
      lbl_weight_payload: "वजन (क्विंटल)",
      lbl_pickup_date: "पिकअप तारीख",
      lbl_est_cost: "अंदाजे भाडे खर्च",
      btn_confirm_logistics: "वाहतूक बुकिंग निश्चित करा",
      orders_subtitle: "थेट ऑर्डर स्थिती आणि एस्क्रो पेमेंट तपासा.",
      no_orders_desc: "स्थानिक बाजार किंवा घाऊक केंद्रातून ऑर्डर करा.",
      btn_explore_market: "स्थानिक बाजार पहा",
      lbl_produce_item: "शेतमाल",
      lbl_escrow_amt: "एस्क्रो रक्कम",
      lbl_parties_dest: "पार्टी व गंतव्य",
      lbl_escrow_secured: "एस्क्रो सुरक्षित",
      btn_update_status: "अपडेट करा",
    },
    gu: {
      nav_dashboard: "ડેશબોર્ડ",
      nav_localmarket: "સ્થાનિક બજાર",
      nav_marketplace: "જથ્થાબંધ કેન્દ્ર",
      nav_demands: "ખરીદદારની માંગ",
      nav_grouping: "લોજિસ્ટિક્સ અને માલસામાન",
      nav_orders: "ઓર્ડર ટ્રેકિંગ",
      nav_mandi: "માર્કેટિંગ યાર્ડ ભાવ",
      nav_profile: "મારી પ્રોફાઇલ",
      dash_title: "સીધો ખેતી વેપાર અને સંયુક્ત માલવાહક",
      dash_subtitle: "ખરીદદારો સાથે સીધા જોડાઓ, ટ્રક ભાડામાં 25% બચાવો અને સુરક્ષિત એસ્ક્રો દ્વારા સોદા કરો.",
      local_market_title: "સ્થાનિક દૈનિક બજાર",
      wholesale_title: "જથ્થાબંધ પાક લોટ",
      buyer_demands_title: "ખરીદદાર માંગ કેન્દ્ર",
      logistics_title: "સંયુક્ત ગ્રામીણ માલવાહક સેવા",
      orders_title: "ઓર્ડર ટ્રેકિંગ",
      mandi_title: "લાઇવ મંડી ભાવો",
      profile_title: "મારી સક્રિય લિસ્ટિંગ અને ઓર્ડર્સ",
      edit_listing_title: "લિસ્ટિંગ સુધારો",
      logistics_book_title: "વાહન બુક કરો",
      buy_modal_title: "એસ્ક્રો સીધી ખરીદી",
      refresh_orders: "ઓર્ડર તાજું કરો",
      no_orders_yet: "હજુ સુધી કોઈ ઓર્ડર નથી",
      stg_order_placed: "ઓર્ડર આપ્યો",
      stg_dispatched: "મોકલી દીધું",
      stg_in_transit: "રસ્તામાં છે",
      stg_delivered: "ડિલિવર થયું",
      mode_shared: "સંયુક્ત (શેરિંગ)",
      mode_individual: "ખાનગી (સમગ્ર વાહન)",
      pool_title: "જથ્થાબંધ બજાર માટે ખેડૂત પૂલિંગ",
      pool_subtitle: "નજીકના ખેડૂતો સાથે મળીને મોટા ઓર્ડર પૂરા કરો અને પરિવહન ખર્ચમાં 35% બચાવો",
      pool_btn: "નજીકના ખેડૂત પૂલિંગ",
      pool_create_btn: "પૂલ બનાવો અને જથ્થાબંધ આગળ વધો",
      pool_combined_vol: "કુલ સંયુક્ત જથ્થો",
      pool_savings: "અંદાજિત નૂર બચત",
      pool_target_market: "લક્ષ્ય જથ્થાબંધ મંડી",
      pool_select_farmer: "પૂલિંગ માટે પસંદ કરો",
      pool_selected: "પૂલમાં સામેલ",
      pool_filter_crop: "પાક મુજબ ફિલ્ટર કરો",
      pool_my_qty: "મારું પાક યોગદાન (ક્વિન્ટલ)",
      pool_active_title: "સક્રિય ખેડૂત પૂલ",
      crop_name_lbl: "પાક / પેદાશનું નામ",
      quantity_lbl: "જથ્થો",
      price_lbl: "ભાવ ₹ માં",
      location_lbl: "સ્થળ / માર્કેટ યાર્ડ",
      btn_cancel: "રદ કરો",
      btn_save_changes: "ફેરફારો સાચવો",
      lbl_booking_mode: "બુકિંગ મોડ પસંદ કરો",
      mode_shared_desc: "ટ્રક સ્પેસ શેર કરો. ક્વિન્ટલ દીઠ ચૂકવણી કરો. ~25% બચાવો.",
      mode_individual_desc: "સીધા પરિવહન માટે સમર્પિત વાહન બુક કરો.",
      lbl_pickup_farm: "પિકઅપ ખેતર / ગામ",
      lbl_drop_mandi: "ડ્રોપ મંડી",
      lbl_crop_type: "પાકનો પ્રકાર",
      lbl_weight_payload: "વજન (ક્વિન્ટલ)",
      lbl_pickup_date: "પિકઅપ તારીખ",
      lbl_est_cost: "અંદાજિત નૂર ખર્ચ",
      btn_confirm_logistics: "લોજિસ્ટિક્સ બુકિંગ કન્ફર્મ કરો",
      orders_subtitle: "લાઇવ ઓર્ડર સ્થિતિ અને એસ્ક્રો ચુકવણી ટ્રેક કરો.",
      no_orders_desc: "સ્થાનિક બજાર અથવા જથ્થાબંધ કેન્દ્રમાંથી ઓર્ડર આપો.",
      btn_explore_market: "સ્થાનિક બજાર જુઓ",
      lbl_produce_item: "ઉત્પાદન વસ્તુ",
      lbl_escrow_amt: "એસ્ક્રો રકમ",
      lbl_parties_dest: "પક્ષકારો અને ગંતવ્ય",
      lbl_escrow_secured: "એસ્ક્રો સુરક્ષિત",
      btn_update_status: "અપડેટ કરો",
    },
    bn: {
      nav_dashboard: "ড্যাশবোর্ড",
      nav_localmarket: "স্থানীয় বাজার",
      nav_marketplace: "পাইকারি হাব",
      nav_demands: "ক্রেতার চাহিদা",
      nav_grouping: "লজিস্টিক ও মালবাহী",
      nav_orders: "অর্ডার ট্র্যাকিং",
      nav_mandi: "মান্ডির দাম",
      nav_profile: "আমার প্রোফাইল",
      dash_title: "সরাসরি খামার বাণিজ্য এবং যৌথ পরিবহন",
      dash_subtitle: "ক্রেতাদের সাথে সরাসরি যোগাযোগ করুন, ২৫% পরিবহন খরচ বাঁচান এবং সুরক্ষিত এসক্রো সুবিধা পান।",
      local_market_title: "স্থানীয় দৈনিক বাজার",
      wholesale_title: "পাইকারি শস্য লট",
      buyer_demands_title: "ক্রেতার চাহিদা কেন্দ্র",
      logistics_title: "যৌথ গ্রামীণ মালবাহী পরিবহন",
      orders_title: "অর্ডার ট্র্যাকিং",
      mandi_title: "লাইভ মান্ডি দর",
      profile_title: "আমার সক্রিয় তালিকা ও অর্ডার",
      edit_listing_title: "তালিকা সম্পাদনা",
      logistics_book_title: "পরিবহন বুক করুন",
      buy_modal_title: "এসক্রো সরাসরি ক্রয়",
      refresh_orders: "অর্ডার রিফ্রেশ করুন",
      no_orders_yet: "এখনও কোনও অর্ডার নেই",
      stg_order_placed: "অর্ডার করা হয়েছে",
      stg_dispatched: "পাঠানো হয়েছে",
      stg_in_transit: "পথে আছে",
      stg_delivered: "পৌঁছে গেছে",
      mode_shared: "যৌথ (শেয়ার্ড)",
      mode_individual: "ব্যক্তিগত (প্রাইভেট ট্রাক)",
      pool_title: "পাইকারি বাজারের জন্য কৃষক পুলিং",
      pool_subtitle: "নিকটবর্তী কৃষকদের সাথে একত্রিত হয়ে বড় অর্ডার পূরণ করুন এবং পরিবহন খরচে ৩৫% সাশ্রয় করুন",
      pool_btn: "নিকটবর্তী কৃষক পুলিং",
      pool_create_btn: "পুল তৈরি করুন এবং পাইকারিতে এগিয়ে যান",
      pool_combined_vol: "মোট সম্মিলিত পরিমাণ",
      pool_savings: "আনুমানিক পরিবহন সাশ্রয়",
      pool_target_market: "টার্গেট পাইকারি মান্ডি",
      pool_select_farmer: "পুলিংয়ের জন্য নির্বাচন করুন",
      pool_selected: "পুলে অন্তর্ভুক্ত",
      pool_filter_crop: "ফসল অনুযায়ী ফিল্টার",
      pool_my_qty: "আমার ফসলের অবদান (কুইন্টাল)",
      pool_active_title: "সক্রিয় কৃষক পুল",
      crop_name_lbl: "ফসল / পণ্যের নাম",
      quantity_lbl: "পরিমাণ",
      price_lbl: "মূল্য ₹ তে",
      location_lbl: "অবস্থান / মান্ডি",
      btn_cancel: "বাতিল করুন",
      btn_save_changes: "পরিবর্তন সংরক্ষণ করুন",
      lbl_booking_mode: "বুকিং মোড নির্বাচন করুন",
      mode_shared_desc: "ট্রাক স্পেস শেয়ার করুন। প্রতি কুইন্টালে পরিশোধ করুন। ~২৫% বাঁচান।",
      mode_individual_desc: "সরাসরি পরিবহনের জন্য পুরো ব্যক্তিগত গাড়ি বুক করুন।",
      lbl_pickup_farm: "পিকআপ খামার / গ্রাম",
      lbl_drop_mandi: "ড্রপ মান্ডি",
      lbl_crop_type: "ফসলের ধরন",
      lbl_weight_payload: "ওজন (কুইন্টাল)",
      lbl_pickup_date: "পিকআপ তারিখ",
      lbl_est_cost: "আনুমানিক পরিবহন খরচ",
      btn_confirm_logistics: "লজিস্টিক বুকিং নিশ্চিত করুন",
      orders_subtitle: "লাইভ অর্ডার স্ট্যাটাস এবং এসক্রো পেমেন্ট ট্র্যাক করুন।",
      no_orders_desc: "স্থানীয় বাজার বা পাইকারি হাব থেকে অর্ডার দিন।",
      btn_explore_market: "স্থানীয় বাজার দেখুন",
      lbl_produce_item: "পণ্যের নাম",
      lbl_escrow_amt: "এসক্রো পরিমাণ",
      lbl_parties_dest: "পক্ষ ও গন্তব্য",
      lbl_escrow_secured: "এসক্রো সুরক্ষিত",
      btn_update_status: "আপডেট করুন",
    },
    te: {
      nav_dashboard: "డాష్‌బోర్డ్",
      nav_localmarket: "స్థానిక మార్కెట్",
      nav_marketplace: "టోకు కేంద్రం",
      nav_demands: "కొనుగోలుదారు డిమాండ్లు",
      nav_grouping: "లాజిస్టిక్స్ & రవాణా",
      nav_orders: "ఆర్డర్ ట్రాకింగ్",
      nav_mandi: "మార్కెట్ ధరలు",
      nav_profile: "నా ప్రొఫైల్",
      dash_title: "ప్రత్యక్ష వ్యవసాయ వాణిజ్యం & సరుకు రవాణా",
      dash_subtitle: "కొనుగోలుదారులతో నేరుగా కనెక్ట్ అవ్వండి, లారీ అద్దెలో 25% ఆదా చేసుకోండి.",
      local_market_title: "స్థానిక రోజువారీ మార్కెట్",
      wholesale_title: "టోకు పంట లాట్లు",
      buyer_demands_title: "కొనుగోలుదారుల డిమాండ్ హబ్",
      logistics_title: "ఉమ్మడి గ్రామీణ సరుకు రవాణా",
      orders_title: "ఆర్డర్ ట్రాకింగ్",
      mandi_title: "లైవ్ మండి ధరలు",
      profile_title: "నా క్రియాశీల జాబితాలు & ఆర్డర్లు",
      edit_listing_title: "జాబితాను సవరించండి",
      logistics_book_title: "రవాణాను బుక్ చేయండి",
      buy_modal_title: "ఎస్క్రో ప్రత్యక్ష కొనుగోలు",
      refresh_orders: "ఆర్డర్‌లను రిఫ్రెష్ చేయండి",
      no_orders_yet: "ఆర్డర్‌లు లేవు",
      stg_order_placed: "ఆర్డర్ చేయబడింది",
      stg_dispatched: "రవాణా ప్రారంభమైంది",
      stg_in_transit: "మార్గంలో ఉంది",
      stg_delivered: "చేరింది",
      mode_shared: "ఉమ్మడి (షేర్డ్)",
      mode_individual: "వ్యక్తిగత (ప్రైవేట్)",
      pool_title: "టోకు మార్కెట్ల కోసం రైతు పూలింగ్",
      pool_subtitle: "రవాణా ఖర్చులను 35% తగ్గించుకోవడానికి సమీపంలోని రైతులతో జట్టుకట్టండి",
      pool_btn: "సమీప రైతుల పూలింగ్",
      pool_create_btn: "పూల్ సృష్టించి టోకుకు కొనసాగండి",
      pool_combined_vol: "మొత్తం కలిపిన పరిమాణం",
      pool_savings: "అంచనా సరుకు రవాణా పొదుపు",
      pool_target_market: "టార్గెట్ టోకు మండి",
      pool_select_farmer: "పూలింగ్ కోసం ఎంచుకోండి",
      pool_selected: "పూల్‌లో చేర్చబడింది",
      pool_filter_crop: "పంట రకం ద్వారా ఫిల్టర్ చేయండి",
      pool_my_qty: "నా పంట వాటా (క్వింటాళ్ళు)",
      pool_active_title: "రూపొందించిన రైతు పూల్స్",
      crop_name_lbl: "పంట / ఉత్పత్తి పేరు",
      quantity_lbl: "పరిమాణం",
      price_lbl: "ధర ₹ లో",
      location_lbl: "ప్రాంతం / మార్కెట్",
      btn_cancel: "రద్దు చేయండి",
      btn_save_changes: "మార్పులను సేవ్ చేయండి",
      lbl_booking_mode: "బుకింగ్ విధానాన్ని ఎంచుకోండి",
      mode_shared_desc: "లారీ స్థలాన్ని పంచుకోండి. క్వింటాలుకు చెల్లించండి. ~25% ఆదా చేసుకోండి.",
      mode_individual_desc: "ప్రత్యేక రవాణా కోసం పూర్తి ప్రైవేట్ వాహనాన్ని బుక్ చేయండి.",
      lbl_pickup_farm: "పికప్ పొలం / గ్రామం",
      lbl_drop_mandi: "డ్రాప్ మార్కెట్",
      lbl_crop_type: "పంట రకం",
      lbl_weight_payload: "బరువు (క్వింటాళ్ళు)",
      lbl_pickup_date: "పికప్ తేదీ",
      lbl_est_cost: "అంచనా రవాణా ఖర్చు",
      btn_confirm_logistics: "లాజిస్టిక్స్ బుకింగ్ నిర్ధారించండి",
      orders_subtitle: "ఆర్డర్ స్థితి మరియు ఎస్క్రో చెల్లింపును ట్రాక్ చేయండి.",
      no_orders_desc: "డెలివరీ స్థితిని ట్రాక్ చేయడానికి మార్కెట్ నుండి ఆర్డర్ చేయండి.",
      btn_explore_market: "మార్కెట్‌ను అన్వేషించండి",
      lbl_produce_item: "ఉత్పత్తి అంశం",
      lbl_escrow_amt: "ఎస్క్రో మొత్తం",
      lbl_parties_dest: "పార్టీలు & గమ్యం",
      lbl_escrow_secured: "ఎస్క్రో సురక్షితం",
      btn_update_status: "నవీకరించు",
    },
    ta: {
      nav_dashboard: "டாஷ்போர்டு",
      nav_localmarket: "உள்ளூர் சந்தை",
      nav_marketplace: "மொத்த விற்பனை மையம்",
      nav_demands: "வாங்குபவர் தேவைகள்",
      nav_grouping: "சரக்கு & போக்குவரத்து",
      nav_orders: "ஆர்டர் கண்காணிப்பு",
      nav_mandi: "மண்டி விலைகள்",
      nav_profile: "எனது சுயவிவரம்",
      dash_title: "நேரடி விவசாய வர்த்தகம் & பகிரப்பட்ட சரக்கு",
      dash_subtitle: "வாங்குபவர்களுடன் நேரடியாக இணையுங்கள், லாரி வாடகையில் 25% சேமிக்கவும்.",
      local_market_title: "உள்ளூர் தினசரி சந்தை",
      wholesale_title: "மொத்த பயிர் வரத்து",
      buyer_demands_title: "வாங்குபவர் தேவை மையம்",
      logistics_title: "பகிரப்பட்ட கிராமப்புற சரக்கு சேவை",
      orders_title: "ஆர்டர் கண்காணிப்பு",
      mandi_title: "நேரலை மண்டி விலைகள்",
      profile_title: "எனது பட்டியல்கள் & ஆர்டர்கள்",
      edit_listing_title: "பட்டியலைத் திருத்தவும்",
      logistics_book_title: "வாகனம் முன்பதிவு செய்",
      buy_modal_title: "எஸ்க்ரோ நேரடி கொள்முதல்",
      refresh_orders: "ஆர்டர்களைப் புதுப்பிக்கவும்",
      no_orders_yet: "ஆர்டர்கள் எதுவும் இல்லை",
      stg_order_placed: "ஆர்டர் செய்யப்பட்டது",
      stg_dispatched: "அனுப்பப்பட்டது",
      stg_in_transit: "வழியில் உள்ளது",
      stg_delivered: "டெலிவரி செய்யப்பட்டது",
      mode_shared: "பகிர்வு (ஷேரிங்)",
      mode_individual: "தனிப்பட்ட (சொந்த வாகனம்)",
      pool_title: "மொத்த சந்தைகளுக்கான விவசாயிகள் குழு",
      pool_subtitle: "போக்குவரத்து செலவை 35% வரை குறைக்க அருகிலுள்ள விவசாயிகளுடன் இணையுங்கள்",
      pool_btn: "அருகிலுள்ள விவசாயிகள் குழு",
      pool_create_btn: "குழுவை உருவாக்கி மொத்த விற்பனைக்கு செல்லவும்",
      pool_combined_vol: "மொத்த ஒருங்கிணைந்த அளவு",
      pool_savings: "மதிப்பிடப்பட்ட சரக்கு சேமிப்பு",
      pool_target_market: "இலக்கு மொத்த மண்டி",
      pool_select_farmer: "குழுவிற்கு தேர்ந்தெடுக்கவும்",
      pool_selected: "குழுவில் சேர்க்கப்பட்டது",
      pool_filter_crop: "பயிர் வகை மூலம் வடிகட்டவும்",
      pool_my_qty: "எனது பயிர் பங்களிப்பு (குவிண்டால்)",
      pool_active_title: "செயலில் உள்ள விவசாயக் குழுக்கள்",
      crop_name_lbl: "பயிர் / விளைபொருள் பெயர்",
      quantity_lbl: "அளவு",
      price_lbl: "விலை ₹ இல்",
      location_lbl: "இடம் / சந்தை",
      btn_cancel: "ரத்து செய்",
      btn_save_changes: "மாற்றங்களைச் சேமிக்கவும்",
      lbl_booking_mode: "முன்பதிவு முறையைத் தேர்ந்தெடுக்கவும்",
      mode_shared_desc: "லாரி இடத்தை பகிருங்கள். குவிண்டால் வாரியாக செலுத்துங்கள். ~25% சேமிக்கவும்.",
      mode_individual_desc: "நேரடி அனுப்புதலுக்காக பிரத்யேக சொந்த வாகனத்தை வாடகைக்கு எடுக்கவும்.",
      lbl_pickup_farm: "பிக்கப் பண்ணை / கிராமம்",
      lbl_drop_mandi: "இறக்கும் மண்டி",
      lbl_crop_type: "பயிர் வகை",
      lbl_weight_payload: "எடை (குவிண்டால்)",
      lbl_pickup_date: "பிக்கப் தேதி",
      lbl_est_cost: "மதிப்பிடப்பட்ட சரக்கு கட்டணம்",
      btn_confirm_logistics: "சரக்கு முன்பதிவை உறுதிப்படுத்தவும்",
      orders_subtitle: "நேரலை ஆர்டர் நிலை மற்றும் எஸ்க்ரோ பாதுகாப்பை கண்காணிக்கவும்.",
      no_orders_desc: "சந்தையில் இருந்து ஆர்டர் செய்து டெலிவரியை கண்காணிக்கவும்.",
      btn_explore_market: "சந்தையை ஆராயுங்கள்",
      lbl_produce_item: "விளைபொருள் உருப்படி",
      lbl_escrow_amt: "எஸ்க்ரோ தொகை",
      lbl_parties_dest: "தரப்பினர் & சேருமிடம்",
      lbl_escrow_secured: "எஸ்க்ரோ பாதுகாக்கப்பட்டது",
      btn_update_status: "புதுப்பிக்கவும்",
    },
    kn: {
      nav_dashboard: "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್",
      nav_localmarket: "ಸ್ಥಳೀಯ ಮಾರುಕಟ್ಟೆ",
      nav_marketplace: "ಸಗಟು ಕೇಂದ್ರ",
      nav_demands: "ಖರೀದಿದಾರರ ಬೇಡಿಕೆಗಳು",
      nav_grouping: "ಸಾರಿಗೆ ಮತ್ತು ಸರಕು",
      nav_orders: "ಆರ್ಡರ್ ಟ್ರ್ಯಾಕಿಂಗ್",
      nav_mandi: "ಮಂಡಿ ದರಗಳು",
      nav_profile: "ನನ್ನ ಪ್ರೊಫೈಲ್",
      dash_title: "ನೇರ ಕೃಷಿ ವ್ಯಾಪಾರ ಮತ್ತು ಹಂಚಿಕೆಯ ಸಾರಿಗೆ",
      dash_subtitle: "ಖರೀದಿದಾರರೊಂದಿಗೆ ನೇರವಾಗಿ ಸಂಪರ್ಕ ಸಾಧಿಸಿ, ಸಾರಿಗೆ ವೆಚ್ಚದಲ್ಲಿ 25% ಉಳಿಸಿ.",
      local_market_title: "ಸ್ಥಳೀಯ ದೈನಂದಿನ ಮಾರುಕಟ್ಟೆ",
      wholesale_title: "ಸಗಟು ಬೆಳೆ ಲಾಟ್‌ಗಳು",
      buyer_demands_title: "ಖರೀದಿದಾರರ ಬೇಡಿಕೆ ಹಬ್",
      logistics_title: "ಹಂಚಿಕೆಯ ಗ್ರಾಮೀಣ ಸರಕು ಸಾರಿಗೆ",
      orders_title: "ಆರ್ಡರ್ ಟ್ರ್ಯಾಕಿಂಗ್",
      mandi_title: "ಲೈವ್ ಮಂಡಿ ದರಗಳು",
      profile_title: "ನನ್ನ ಸಕ್ರಿಯ ಪಟ್ಟಿಗಳು ಮತ್ತು ಆರ್ಡರ್‌ಗಳು",
      edit_listing_title: "ಪಟ್ಟಿಯನ್ನು ಸಂಪಾದಿಸಿ",
      logistics_book_title: "ಸಾರಿಗೆ ಬುಕ್ ಮಾಡಿ",
      buy_modal_title: "ಎಸ್ಕ್ರೋ ನೇರ ಖರೀದಿ",
      refresh_orders: "ಆರ್ಡರ್‌ಗಳನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಿ",
      no_orders_yet: "ಯಾವುದೇ ಆರ್ಡರ್ ಇಲ್ಲ",
      stg_order_placed: "ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ",
      stg_dispatched: "ರವಾನಿಸಲಾಗಿದೆ",
      stg_in_transit: "ದಾರಿಯಲ್ಲಿದೆ",
      stg_delivered: "ತಲುಪಿಸಲಾಗಿದೆ",
      mode_shared: "ಹಂಚಿಕೆಯ (ಪೂಲಿಂಗ್)",
      mode_individual: "ವೈಯಕ್ತಿಕ (ಖಾಸಗಿ ವಾಹನ)",
      pool_title: "ಸಗಟು ಮಾರುಕಟ್ಟೆಗಳಿಗೆ ರೈತರ ಪೂಲಿಂಗ್",
      pool_subtitle: "ಸಾರಿಗೆ ವೆಚ್ಚವನ್ನು 35% ರಷ್ಟು ಉಳಿಸಲು ಹತ್ತಿರದ ರೈತರೊಂದಿಗೆ ಒಗ್ಗೂಡಿ",
      pool_btn: "ಹತ್ತಿರದ ರೈತರ ಪೂಲಿಂಗ್",
      pool_create_btn: "ಪೂಲ್ ರಚಿಸಿ ಮತ್ತು ಸಗಟು ಮಾರಾಟಕ್ಕೆ ಮುಂದುವರಿಯಿರಿ",
      pool_combined_vol: "ಒಟ್ಟು ಸಂಯೋಜಿತ ಪ್ರಮಾಣ",
      pool_savings: "ಅಂದಾಜು ಸಾರಿಗೆ ಉಳಿತಾಯ",
      pool_target_market: "ಗುರಿ ಸಗಟು ಮಂಡಿ",
      pool_select_farmer: "ಪೂಲಿಂಗ್‌ಗಾಗಿ ಆಯ್ಕೆಮಾಡಿ",
      pool_selected: "ಪೂಲ್‌ನಲ್ಲಿ ಸೇರಿಸಲಾಗಿದೆ",
      pool_filter_crop: "ಬೆಳೆ ಪ್ರಕಾರದಿಂದ ಫಿಲ್ಟರ್ ಮಾಡಿ",
      pool_my_qty: "ನನ್ನ ಬೆಳೆ ಕೊಡುಗೆ (ಕ್ವಿಂಟಾಲ್)",
      pool_active_title: "ರೂಪಿಸಲಾದ ರೈತ ಪೂಲ್‌ಗಳು",
      crop_name_lbl: "ಬೆಳೆ / ಉತ್ಪನ್ನದ ಹೆಸರು",
      quantity_lbl: "ಪ್ರಮಾಣ",
      price_lbl: "ಬೆಲೆ ₹ ನಲ್ಲಿ",
      location_lbl: "ಸ್ಥಳ / ಮಂಡಿ",
      btn_cancel: "ರದ್ದುಮಾಡಿ",
      btn_save_changes: "ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ",
      lbl_booking_mode: "ಬುಕಿಂಗ್ ಮೋಡ್ ಆಯ್ಕೆಮಾಡಿ",
      mode_shared_desc: "ಟ್ರಕ್ ಜಾಗವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ. ಪ್ರತಿ ಕ್ವಿಂಟಾಲ್‌ಗೆ ಪಾವತಿಸಿ. ~25% ಉಳಿಸಿ.",
      mode_individual_desc: "ನೇರ ರವಾನೆಗಾಗಿ ಪ್ರತ್ಯೇಕ ಖಾಸಗಿ ವಾಹನವನ್ನು ಬುಕ್ ಮಾಡಿ.",
      lbl_pickup_farm: "ಪಿಕಪ್ ಫಾರ್ಮ್ / ಗ್ರಾಮ",
      lbl_drop_mandi: "ಡ್ರಾಪ್ ಮಂಡಿ",
      lbl_crop_type: "ಬೆಳೆ ಪ್ರಕಾರ",
      lbl_weight_payload: "ತೂಕ (ಕ್ವಿಂಟಾಲ್)",
      lbl_pickup_date: "ಪಿಕಪ್ ದಿನಾಂಕ",
      lbl_est_cost: "ಅಂದಾಜು ಸಾರಿಗೆ ವೆಚ್ಚ",
      btn_confirm_logistics: "ಸಾರಿಗೆ ಬುಕಿಂಗ್ ಖಚಿತಪಡಿಸಿ",
      orders_subtitle: "ಲೈವ್ ಆರ್ಡರ್ ಸ್ಥಿತಿ ಮತ್ತು ಎಸ್ಕ್ರೋ ಪಾವತಿ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ.",
      no_orders_desc: "ಮಾರುಕಟ್ಟೆಯಿಂದ ಆರ್ಡರ್ ಮಾಡಿ ಡೆಲಿವರಿ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ.",
      btn_explore_market: "ಸ್ಥಳೀಯ ಮಾರುಕಟ್ಟೆ ಅನ್ವೇಷಿಸಿ",
      lbl_produce_item: "ಉತ್ಪನ್ನದ ಐಟಂ",
      lbl_escrow_amt: "ಎಸ್ಕ್ರೋ ಮೊತ್ತ",
      lbl_parties_dest: "ಪಕ್ಷಗಳು & ಗಮ್ಯಸ್ಥಾನ",
      lbl_escrow_secured: "ಎಸ್ಕ್ರೋ ಸುರಕ್ಷಿತ",
      btn_update_status: "ನವೀಕರಿಸಿ",
    },
  };

  // Common phrases mapping (for elements that don't have explicit data-i18n key)
  const PHRASE_MAP = {
    "Select Language / भाषा चुनें": {
      hi: "भाषा चुनें (Select Language)",
      pb: "ਭਾਸ਼ਾ ਚੁਣੋ (Select Language)",
      mr: "भाषा निवडा (Select Language)",
      gu: "ભાષા પસંદ કરો (Select Language)",
      bn: "ভাষা নির্বাচন করুন (Select Language)",
      te: "భాషను ఎంచుకోండి (Select Language)",
      ta: "மொழியைத் தேர்ந்தெடுக்கவும் (Select Language)",
      kn: "ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ (Select Language)",
    },
    "Select Role / भूमिका": {
      hi: "भूमिका चुनें (Select Role)",
      pb: "ਭੂਮਿਕਾ ਚੁਣੋ (Select Role)",
      mr: "भूमिका निवडा (Select Role)",
      gu: "ભૂમિકા પસંદ કરો (Select Role)",
      bn: "ভূমিকা নির্বাচন করুন (Select Role)",
      te: "పాత్రను ఎంచుకోండి (Select Role)",
      ta: "பங்கைத் தேர்ந்தெடுக்கவும் (Select Role)",
      kn: "ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ (Select Role)",
    },
    "Full Name": {
      hi: "पूरा नाम",
      pb: "ਪੂਰਾ ਨਾਮ",
      mr: "पूर्ण नाव",
      gu: "પૂરું નામ",
      bn: "পুরো নাম",
      te: "పూర్తి పేరు",
      ta: "முழு பெயர்",
      kn: "ಪೂರ್ಣ ಹೆಸರು",
    },
    "Mobile Number": {
      hi: "मोबाइल नंबर",
      pb: "ਮੋਬਾਈਲ ਨੰਬਰ",
      mr: "मोबाइल नंबर",
      gu: "મોબાઇલ નંબર",
      bn: "মোবাইল নম্বর",
      te: "మొబైల్ నంబర్",
      ta: "கைபேசி எண்",
      kn: "ಮೊಬೈಲ್ ಸಂಖ್ಯೆ",
    },
    "Auto-Detect GPS Location": {
      hi: "जीपीएस लोकेशन स्वतः पता लगाएं",
      pb: "ਜੀਪੀਐਸ ਟਿਕਾਣਾ ਆਟੋ-ਡਿਟੈਕਟ ਕਰੋ",
      mr: "जीपीएस स्थान आपोआप शोधा",
      gu: "જીપીએસ સ્થાન આપમેળે શોધો",
      bn: "জিপিএস অবস্থান স্বয়ংক্রিয়ভাবে খুঁজুন",
      te: "GPS స్థానాన్ని గుర్తించండి",
      ta: "ஜிபிஎஸ் இருப்பிடத்தைக் கண்டறியவும்",
      kn: "ಜಿಪಿಎಸ್ ಸ್ಥಳವನ್ನು ಸ್ವಯಂ-ಪತ್ತೆಮಾಡಿ",
    },
    "Send Verification OTP": {
      hi: "सत्यापन ओटीपी भेजें",
      pb: "ਪੁਸ਼ਟੀਕਰਨ ਓਟੀਪੀ ਭੇਜੋ",
      mr: "पडताळणी ओटीपी पाठवा",
      gu: "વેરિફિકેશન ઓટીપી મોકલો",
      bn: "যাচাইকরণ ওটিপি পাঠান",
      te: "ధృవీకరణ OTP పంపండి",
      ta: "சரிபார்ப்பு OTP அனுப்பவும்",
      kn: "ಪರಿಶೀಲನಾ OTP ಕಳುಹಿಸಿ",
    },
    "OTP Verification": {
      hi: "ओटीपी सत्यापन",
      pb: "ਓਟੀਪੀ ਪੁਸ਼ਟੀਕਰਨ",
      mr: "ओटीपी पडताळणी",
      gu: "ઓટીપી ચકાસણી",
      bn: "ওটিপি যাচাইকরণ",
      te: "OTP ధృవీకరణ",
      ta: "OTP சரிபார்ப்பு",
      kn: "OTP ಪರಿಶೀಲನೆ",
    },
    "Sent security code to": {
      hi: "सुरक्षा कोड इस नंबर पर भेजा गया:",
      pb: "ਸੁਰੱਖਿਆ ਕੋਡ ਇਸ ਨੰਬਰ 'ਤੇ ਭੇਜਿਆ ਗਿਆ:",
      mr: "सुरक्षा कोड पाठवला:",
      gu: "સુરક્ષા કોડ મોકલ્યો:",
      bn: "সুরক্ষা কোড পাঠানো হয়েছে:",
      te: "సెక్యూరిటీ కోడ్ పంపబడింది:",
      ta: "பாதுகாப்புக் குறியீடு அனுப்பப்பட்டது:",
      kn: "ಭದ್ರತಾ ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ:",
    },
    "Enter the Security Code": {
      hi: "प्राप्त सुरक्षा कोड दर्ज करें",
      pb: "ਸੁਰੱਖਿਆ ਕੋਡ ਦਰਜ ਕਰੋ",
      mr: "सुरक्षा कोड प्रविष्ट करा",
      gu: "સુરક્ષા કોડ દાખલ કરો",
      bn: "সুরক্ষা কোড লিখুন",
      te: "సెక్యూరిటీ కోడ్ నమోదు చేయండి",
      ta: "பாதுகாப்புக் குறியீட்டை உள்ளிடவும்",
      kn: "ಭದ್ರತಾ ಕೋಡ್ ನಮೂದಿಸಿ",
    },
    "Verify & Access Platform": {
      hi: "सत्यापित करें और प्रवेश करें",
      pb: "ਤਸਦੀਕ ਕਰੋ ਅਤੇ ਦਾਖਲ ਹੋਵੋ",
      mr: "पडताळणी करा आणि प्रवेश करा",
      gu: "ચકાસો અને આગળ વધો",
      bn: "যাচাই করুন এবং প্রবেশ করুন",
      te: "ధృవీకరించి ప్రవేశించండి",
      ta: "சரிபார்த்து உள்நுழையவும்",
      kn: "ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಪ್ರವೇಶಿಸಿ",
    },
    "Voice Assistant": {
      hi: "आवाज सहायक",
      pb: "ਵੌਇਸ ਸਹਾਇਕ",
      mr: "आवाज सहाय्यक",
      gu: "વોઇસ સહાયક",
      bn: "ভয়েস সহকারী",
      te: "వాయిస్ అసిస్టెంట్",
      ta: "குரல் உதவியாளர்",
      kn: "ಧ್ವನಿ ಸಹಾಯಕ",
    },
    "Direct Purchase (Escrow)": {
      hi: "सीधी खरीद (एस्क्रो)",
      pb: "ਸਿੱਧੀ ਖਰੀਦ (ਐਸਕਰੋ)",
      mr: "थेट खरेदी (एस्क्रो)",
      gu: "સીધી ખરીદી (એસ્ક્રો)",
      bn: "সরাসরি ক্রয় (এসক্রো)",
      te: "ప్రత్యక్ష కొనుగోలు (ఎస్క్రో)",
      ta: "நேரடி கொள்முதல் (எஸ்க்ரோ)",
      kn: "ನೇರ ಖರೀದಿ (ಎಸ್ಕ್ರೋ)",
    },
    "Buy Bulk Wholesale Lot": {
      hi: "थोक लॉट खरीदें",
      pb: "ਥੋਕ ਲਾਟ ਖਰੀਦੋ",
      mr: "घाऊक लॉट खरेदी करा",
      gu: "જથ્થાબંધ લોટ ખરીદો",
      bn: "পাইকারি লট কিনুন",
      te: "టోకు లాట్ కొనండి",
      ta: "மொத்த லாட் வாங்கவும்",
      kn: "ಸಗಟು ಲಾಟ್ ಖರೀದಿಸಿ",
    },
    "Edit Listing": {
      hi: "लिस्टिंग संपादित करें",
      pb: "ਸੂਚੀ ਸੋਧੋ",
      mr: "नोंदणी संपादित करा",
      gu: "લિસ્ટિંગ સુધારો",
      bn: "তালিকা সম্পাদনা",
      te: "జాబితాను సవరించండి",
      ta: "பட்டியலைத் திருத்தவும்",
      kn: "ಪಟ್ಟಿಯನ್ನು ಸಂಪಾದಿಸಿ",
    },
    "Produce / Crop Name": {
      hi: "उत्पाद / फसल का नाम",
      pb: "ਉਤਪਾਦ / ਫ਼ਸਲ ਦਾ ਨਾਮ",
      mr: "उत्पादन / पिकाचे नाव",
      gu: "ઉત્પાદન / પાકનું નામ",
      bn: "ফসলের নাম",
      te: "పంట పేరు",
      ta: "பயிர் பெயர்",
      kn: "ಬೆಳೆಯ ಹೆಸರು",
    },
    "Quantity": {
      hi: "मात्रा (Quantity)",
      pb: "ਮਾਤਰਾ (Quantity)",
      mr: "प्रमाण (Quantity)",
      gu: "જથ્થો (Quantity)",
      bn: "পরিমাণ",
      te: "పరిమాణం",
      ta: "அளவு",
      kn: "ಪ್ರಮಾಣ",
    },
    "Price in ₹": {
      hi: "मूल्य (₹ में)",
      pb: "ਕੀਮਤ (₹ ਵਿੱਚ)",
      mr: "किंમત (₹ मध्ये)",
      gu: "કિંમત (₹ માં)",
      bn: "মূল্য (₹)",
      te: "ధర (₹)",
      ta: "விலை (₹)",
      kn: "ಬೆಲೆ (₹)",
    },
    "Location / Mandi Hub": {
      hi: "स्थान / मंडी केंद्र",
      pb: "ਟਿਕਾਣਾ / ਮੰਡੀ ਹੱਬ",
      mr: "स्थान / मंडी केंद्र",
      gu: "સ્થળ / માર્કેટ યાર્ડ",
      bn: "অবস্থান / মান্ডি",
      te: "స్థానం / మార్కెట్",
      ta: "இடம் / மண்டி மையம்",
      kn: "ಸ್ಥಳ / ಮಂಡಿ ಹಬ್",
    },
    "Save Changes": {
      hi: "बदलाव सहेजें",
      pb: "ਬਦਲਾਅ ਸੁਰੱਖਿਅਤ ਕਰੋ",
      mr: "बदल जतन करा",
      gu: "ફેરફારો સાચવો",
      bn: "সংরক্ষণ করুন",
      te: "మార్పులను సేవ్ చేయండి",
      ta: "சேமிக்கவும்",
      kn: "ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ",
    },
    "Cancel": {
      hi: "रद्द करें",
      pb: "ਰੱਦ ਕਰੋ",
      mr: "रद्द करा",
      gu: "રદ કરો",
      bn: "বাতিল করুন",
      te: "రద్దు చేయండి",
      ta: "ரத்து செய்",
      kn: "ರದ್ದುಮಾಡಿ",
    },
    "Book Freight Transport": {
      hi: "माल ढुलाई परिवहन बुक करें",
      pb: "ਭਾੜਾ ਵਾਹਨ ਬੁੱਕ ਕਰੋ",
      mr: "वाहतूक बुक करा",
      gu: "માલવાહક બુક કરો",
      bn: "মালবাহী পরিবহন বুক করুন",
      te: "సరుకు రవాణాను బుక్ చేయండి",
      ta: "சரக்கு முன்பதிவு செய்",
      kn: "ಸರಕು ಸಾರಿಗೆ ಬುಕ್ ಮಾಡಿ",
    },
    "Select Booking Mode": {
      hi: "बुकिंग मोड चुनें",
      pb: "ਬੁਕਿੰਗ ਮੋਡ ਚੁਣੋ",
      mr: "बुकिंग पद्धत निवडा",
      gu: "બુકિંગ મોડ પસંદ કરો",
      bn: "বুকিং মোড নির্বাচন করুন",
      te: "బుకింగ్ మోడ్‌ను ఎంచుకోండి",
      ta: "முன்பதிவு முறையைத் தேர்ந்தெடுக்கவும்",
      kn: "ಬುಕಿಂಗ್ ಮೋಡ್ ಆಯ್ಕೆಮಾಡಿ",
    },
    "Pickup Farm / Hub": {
      hi: "पिकअप फार्म / गांव",
      pb: "ਚੁੱਕਣ ਦਾ ਸਥਾਨ / ਪਿੰਡ",
      mr: "पिकअप ठिकाण / गाव",
      gu: "પિકઅપ ફાર્મ / ગામ",
      bn: "পিকআপ খামার / গ্রাম",
      te: "పికప్ పొలం / గ్రామం",
      ta: "பிக்அப் பண்ணை / கிராமம்",
      kn: "ಪಿಕಪ್ ತೋಟ / ಹಳ್ಳಿ",
    },
    "Drop Mandi / Market": {
      hi: "ड्रॉप मंडी / गंतव्य",
      pb: "ਮੰਜ਼ਿਲ ਮੰਡੀ / ਸ਼ਹਿਰ",
      mr: "गंतव्य मंडी / शहर",
      gu: "ડ્રોપ માર્કેટિંગ યાર્ડ",
      bn: "গন্তব্য মান্ডি / বাজার",
      te: "డ్రాప్ మండి / మార్కెట్",
      ta: "சேருமிடம் மண்டி",
      kn: "ತಲುಪಿಸುವ ಮಂಡಿ",
    },
    "Produce / Crop Type": {
      hi: "फसल / उपज का प्रकार",
      pb: "ਫ਼ਸਲ ਦੀ ਕਿਸਮ",
      mr: "पिकाचा प्रकार",
      gu: "પાકનો પ્રકાર",
      bn: "ফসলের ধরন",
      te: "పంట రకం",
      ta: "பயிர் வகை",
      kn: "ಬೆಳೆಯ ವಿಧ",
    },
    "Weight / Payload (Quintals)": {
      hi: "वजन (क्विंटल में)",
      pb: "ਭਾਰ (ਕੁਇੰਟਲ ਵਿੱਚ)",
      mr: "वजन (क्विंटलमध्ये)",
      gu: "વજન (ક્વિન્ટલમાં)",
      bn: "ওজন (কুইন্টাল)",
      te: "బరువు (క్వింటాళ్లలో)",
      ta: "எடை (குவிண்டால்)",
      kn: "ತೂಕ (ಕ್ವಿಂಟಾಲ್)",
    },
    "Pickup Date": {
      hi: "पिकअप की तारीख",
      pb: "ਚੁੱਕਣ ਦੀ ਮਿਤੀ",
      mr: "पिकअप तारीख",
      gu: "પિકઅપ તારીખ",
      bn: "পিকআপের তারিখ",
      te: "పికప్ తేదీ",
      ta: "பிக்அப் தேதி",
      kn: "ಪಿಕಪ್ ದಿನಾಂಕ",
    },
    "Estimated Freight Cost": {
      hi: "अनुमानित माल भाड़ा",
      pb: "ਅੰਦਾਜ਼ਨ ਭਾੜਾ",
      mr: "अंदाजे वाहतूक खर्च",
      gu: "અંદાજિત માલભાડું",
      bn: "আনুমানিক পরিবহন খরচ",
      te: "అంచనా సరుకు రవాణా ఖర్చు",
      ta: "மதிப்பிடப்பட்ட சரக்கு கட்டணம்",
      kn: "ಅಂದಾಜು ಸಾರಿಗೆ ವೆಚ್ಚ",
    },
    "Confirm Logistics Booking": {
      hi: "लॉजिस्टिक्स बुकिंग सुनिश्चित करें",
      pb: "ਬੁਕਿੰਗ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ",
      mr: "वाहतूक बुकिंग निश्चित करा",
      gu: "બુકિંગ કન્ફર્મ કરો",
      bn: "বুকিং নিশ্চিত করুন",
      te: "బుకింగ్‌ను నిర్ధారించండి",
      ta: "முன்பதிவை உறுதி செய்",
      kn: "ಬುಕಿಂಗ್ ದೃಢೀಕರಿಸಿ",
    },
    "Ask or speak something...": {
      hi: "कुछ पूछें या बोलें...",
      pb: "ਕੁਝ ਪੁੱਛੋ ਜਾਂ ਬੋਲੋ...",
      mr: "काही विचारा किंवा बोला...",
      gu: "કંઈક પૂછો અથવા બોલો...",
      bn: "কিছু জিজ্ঞাসা করুন বা বলুন...",
      te: "ఏదైనా అడగండి లేదా మాట్లాడండి...",
      ta: "ஏதாவது கேளுங்கள் அல்லது பேசுங்கள்...",
      kn: "ಏನನ್ನಾದರೂ ಕೇಳಿ ಅಥವಾ ಮಾತನಾಡಿ...",
    },
    "Search crop or mandi...": {
      hi: "फसल या मंडी खोजें...",
      pb: "ਫ਼ਸਲ ਜਾਂ ਮੰਡੀ ਖੋਜੋ...",
      mr: "पीक किंवा मंडी शोधा...",
      gu: "પાક અથવા યાર્ડ શોધો...",
      bn: "ফসল বা মান্ডি অনুসন্ধান করুন...",
      te: "పంట లేదా మండిని శోధించండి...",
      ta: "பயிர் அல்லது மண்டியைத் தேடுங்கள்...",
      kn: "ಬೆಳೆ ಅಥವಾ ಮಂಡಿಯನ್ನು ಹುಡುಕಿ...",
    }
  };

  // The modular application consumes the reviewed local dictionaries without
  // starting the legacy observer, duplicate language handlers or AI fallback.
  window.KrishiDictionary = DICTIONARY;
  window.KrishiPhraseMap = PHRASE_MAP;
  if (window.KRISHI_MODULAR_I18N) return;

  const TranslationManager = {
    currentLang: "en",
    inFlight: false,

    cacheKey(targetLang, originalText) {
      return `ks_i18n:${targetLang}:${originalText}`;
    },

    readCache(targetLang, originalText) {
      try {
        return localStorage.getItem(this.cacheKey(targetLang, originalText));
      } catch (e) {
        return null;
      }
    },

    writeCache(targetLang, originalText, translated) {
      try {
        localStorage.setItem(this.cacheKey(targetLang, originalText), translated);
      } catch (e) {
        // quota exceeded or private mode
      }
    },

    langSelects() {
      return ["lang-select", "header-lang-select", "language-select"]
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    },

    captureOriginal(el) {
      if (!el.hasAttribute("data-original-text")) {
        const text = (el.innerText || "").trim();
        if (text) el.setAttribute("data-original-text", text);
      }
      return el.getAttribute("data-original-text") || "";
    },

    capturePlaceholder(el) {
      if (!el.hasAttribute("data-original-placeholder")) {
        const ph = el.getAttribute("placeholder") || "";
        if (ph) el.setAttribute("data-original-placeholder", ph);
      }
      return el.getAttribute("data-original-placeholder") || "";
    },

    scanNodes() {
      return Array.from(document.querySelectorAll("[data-i18n]"));
    },

        translateDom(root = document) {
      if (!root) return;
      const targetLang = this.currentLang || "en";
      if (targetLang === "en") return;
      const nodes = Array.from(root.querySelectorAll ? root.querySelectorAll("[data-i18n]") : []);
      const placeholders = Array.from(root.querySelectorAll ? root.querySelectorAll("[data-i18n-placeholder], input[placeholder]") : []);
      nodes.forEach((el) => {
        const key = el.getAttribute("data-i18n");
        const originalText = this.captureOriginal(el);
        const translated = this.findLocalTranslation(targetLang, key, originalText);
        if (translated) this.setNodeText(el, translated);
      });
      placeholders.forEach((el) => {
        const originalText = this.capturePlaceholder(el);
        if (!originalText) return;
        const translated = this.findLocalTranslation(targetLang, null, originalText);
        if (translated) el.setAttribute("placeholder", translated);
      });
    },

    scanPlaceholders() {
      return Array.from(document.querySelectorAll("[data-i18n-placeholder], input[placeholder]"));
    },

    syncSelects(targetLang) {
      this.langSelects().forEach((select) => {
        if (select.value !== targetLang) select.value = targetLang;
      });
    },

    /**
     * Look up translation locally first from pre-compiled dictionaries
     */
    findLocalTranslation(targetLang, key, originalText) {
      if (targetLang === "en") return originalText;

      // 1. By explicit data-i18n key
      if (key && DICTIONARY[targetLang] && DICTIONARY[targetLang][key]) {
        return DICTIONARY[targetLang][key];
      }

      // 2. By original English phrase
      if (originalText && PHRASE_MAP[originalText] && PHRASE_MAP[originalText][targetLang]) {
        return PHRASE_MAP[originalText][targetLang];
      }

      // 3. Fallback to localStorage cache
      const cached = this.readCache(targetLang, originalText);
      if (cached) return cached;

      return null;
    },

    /**
     * Restore all DOM elements to English
     */
    restoreEnglish() {
      this.scanNodes().forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (key && DICTIONARY.en[key]) {
          this.setNodeText(el, DICTIONARY.en[key]);
        } else {
          const original = el.getAttribute("data-original-text");
          if (original) this.setNodeText(el, original);
        }
      });

      this.scanPlaceholders().forEach((el) => {
        const original = el.getAttribute("data-original-placeholder");
        if (original) el.setAttribute("placeholder", original);
      });
    },

    setNodeText(el, text) {
      // If element has only text, replace safely
      if (el.children.length === 0) {
        el.innerText = text;
        return;
      }
      // If element has icon children (e.g. <i>), update only text node or first child span
      const textSpan = el.querySelector("span:not([class*='fa-'])");
      if (textSpan) {
        textSpan.innerText = text;
        return;
      }
      let found = false;
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE && node.nodeValue.trim().length > 0) {
          node.nodeValue = " " + text.trim() + " ";
          found = true;
          break;
        }
      }
      if (!found) el.innerText = text;
    },

    /**
     * Main translation function: updates UI immediately and persists selection
     */
    async setLanguage(lang) {
      const targetLang = String(lang || "en").toLowerCase();
      this.currentLang = targetLang;

      // Persist across reloads in localStorage and sessionStorage
      try {
        localStorage.setItem(STORAGE_KEY, targetLang);
        sessionStorage.setItem(STORAGE_KEY, targetLang);
      } catch (e) {
        console.warn("[KrishiTranslator] storage write failed:", e);
      }

      // Update in-memory user if exists
      if (typeof currentUser !== "undefined" && currentUser) {
        currentUser.lang = targetLang;
        try {
          sessionStorage.setItem("ks_user_v2", JSON.stringify(currentUser));
        } catch (e) {}
      }

      // Synchronize all dropdown pickers
      this.syncSelects(targetLang);

      // Restore to English if selected
      if (targetLang === "en") {
        this.restoreEnglish();
        window.dispatchEvent(new CustomEvent("ks:languageChanged", { detail: { lang: "en" } }));
        return;
      }

      const nodes = this.scanNodes();
      const placeholders = this.scanPlaceholders();
      const missingJobs = [];

      // 1. Instant local dictionary translation
      nodes.forEach((el) => {
        const key = el.getAttribute("data-i18n");
        const originalText = this.captureOriginal(el);
        const translated = this.findLocalTranslation(targetLang, key, originalText);

        if (translated) {
          this.setNodeText(el, translated);
        } else if (originalText) {
          missingJobs.push({ kind: "text", el, originalText });
        }
      });

      placeholders.forEach((el) => {
        const originalText = this.capturePlaceholder(el);
        if (!originalText) return;
        const translated = this.findLocalTranslation(targetLang, null, originalText);

        if (translated) {
          el.setAttribute("placeholder", translated);
        } else {
          missingJobs.push({ kind: "placeholder", el, originalText });
        }
      });

      window.dispatchEvent(new CustomEvent("ks:languageChanged", { detail: { lang: targetLang } }));

      // 2. Background AI translation for any missing/dynamic texts
      if (!missingJobs.length || this.inFlight) return;

      this.inFlight = true;
      try {
        const textsToFetch = Array.from(new Set(missingJobs.map((j) => j.originalText))).filter(
          (t) => t.length > 1 && !/^\d+$/.test(t)
        );

        if (!textsToFetch.length) return;

        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetLanguage: targetLang,
            texts: textsToFetch,
          }),
        });

        const data = await res.json();
        const translations = Array.isArray(data.translations) ? data.translations : [];

        const resultMap = {};
        textsToFetch.forEach((orig, idx) => {
          if (translations[idx]) {
            resultMap[orig] = translations[idx];
            this.writeCache(targetLang, orig, translations[idx]);
          }
        });

        // Apply background fetched translations
        missingJobs.forEach((job) => {
          const trans = resultMap[job.originalText];
          if (trans) {
            if (job.kind === "placeholder") job.el.setAttribute("placeholder", trans);
            else this.setNodeText(job.el, trans);
          }
        });
      } catch (err) {
        console.warn("[KrishiTranslator] AI background fetch notice:", err.message);
      } finally {
        this.inFlight = false;
      }
    },
  };

  window.TranslationManager = TranslationManager;
  window.KrishiTranslator = TranslationManager;

  // Global changeLanguage wrapper for direct calls from HTML and JS
  window.changeLanguage = function (lang) {
    return TranslationManager.setLanguage(lang);
  };

  function bindEventsAndInit() {
    // 1. Pre-capture original English strings
    TranslationManager.scanNodes().forEach((el) => TranslationManager.captureOriginal(el));
    TranslationManager.scanPlaceholders().forEach((el) => TranslationManager.capturePlaceholder(el));

    // 2. Attach immediate change event listeners to all dropdown pickers
    TranslationManager.langSelects().forEach((select) => {
      select.removeEventListener("change", handleSelectChange);
      select.addEventListener("change", handleSelectChange);
    });

    // 3. Restore persisted language on boot
    let initialLang = "en";
    try {
      initialLang =
        localStorage.getItem(STORAGE_KEY) ||
        sessionStorage.getItem(STORAGE_KEY) ||
        (document.getElementById("header-lang-select") && document.getElementById("header-lang-select").value) ||
        (document.getElementById("lang-select") && document.getElementById("lang-select").value) ||
        "en";
    } catch (e) {
      initialLang = "en";
    }

    TranslationManager.setLanguage(initialLang);

    // Auto-translate dynamically inserted content
    try {
      const observer = new MutationObserver((mutations) => {
        if (TranslationManager.currentLang === "en") return;
        for (const mut of mutations) {
          for (const node of mut.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              TranslationManager.translateDom(node);
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}

  }

  function handleSelectChange(e) {
    const val = e.target.value;
    if (val) {
      if (typeof window.changeLanguage === "function" && window.changeLanguage !== TranslationManager.setLanguage) {
        window.changeLanguage(val);
      } else {
        TranslationManager.setLanguage(val);
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindEventsAndInit);
  } else {
    bindEventsAndInit();
  }
})();
