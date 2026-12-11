import express, { type Application, type Request, type Response } from "express";
import morgan from "morgan";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import cookieParser from "cookie-parser";
import config from "./app/config";
import cors from "cors";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { redisClient } from "./app/lib/redis";
import crypto from "crypto";

const app: Application = express();

// Security Middleware
app.use(helmet());

// Logger
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// Rate Limiting
const apiLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	max: 100, // Limit each IP to 100 requests per window
	message: {
		status: "ERROR",
		message:
			"Too many requests from this IP, please try again after 15 minutes",
	},
	standardHeaders: true,
	legacyHeaders: false,
});
// Temporarily commented out for load testing:
app.use("/api", apiLimiter);

// Built in Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.text());

app.use(cookieParser());

app.use(
	cors({
		origin: config.backend_url,
		credentials: true,
		optionsSuccessStatus: 200,
	}),
);

// ___________ Root Routes
app.get("/", (req: Request, res: Response) => {
	res.json({
		status: "OK",
		message: "Welcome to MediLink!",
	});
});

// ___________ Test Routes
app.get("/test", (req: Request, res: Response) => {

	// OTP Test
	// redisClient.set("otp: user1@gmail.com", "123456", {
	// 	expiration: {
	// 		type: "EX",
	// 		value: 60
	// 	}
	// })

	// Random Digit Generate (min <= n < max)
	const otp = crypto.randomInt(111111, 1000000); // 111111 <= n < 999999

	res.json({
		status: "OK",
		message: "This routes for testing",
		data: otp
	});
});

// API
app.use("/api/v1/auth", AuthRoutes);


app.use(notFound);
app.use(globalErrorHandler);

export default app;
