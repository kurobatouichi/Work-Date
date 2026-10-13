/**
 * @typedef {{id:string, company?:string, date?:string, activity_code?:string, customer_id?:string, status?:string}} Lead
 * @typedef {{id:string, name:string, sign_date?:string, activity_codes?:string[]}} Customer
 * @typedef {{customer:string, month:string, amount:number}} Revenue
 * @typedef {{id:string, stat_date:string, actual_count:number|null, actual_exposure:number|null, consultations:number|null, exposure_ids:string[], lead_ids:string[], customer_ids:string[], snapshot?:Object}} PromotionTracking
 * @typedef {{id:string, project_id:string, content_id:string, activity_code?:string, lead_ids?:string[], customer_ids?:string[], tracking?:PromotionTracking[]}} PromotionDelivery
 * @typedef {{meta:Object, channels:Object, activities:Object[], leads:Lead[], customers:Customer[], revenues:Revenue[], promotion_deliveries?:PromotionDelivery[]}} DashboardData
 */
